import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { removeMember } from "../db/members.ts";
import { createProject, deleteProject } from "../db/projects.ts";
import { membership, projectTask, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { MAX_TASKS_PER_PROJECT } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Tareas de un proyecto (ADR-064).

const WEB = "https://app.example.com";
const TASK = {
  kind: "request",
  title: "El formulario no llega",
  detail: "Hola:\n\tdesde ayer no recibo mensajes 🙁",
  priority: "high",
  pieces: [{ id: "nova/apps/web", name: "web" }],
  ruleId: null,
  assigneeId: null,
};
const PROBLEM = { ...TASK, kind: "problem", ruleId: "deployment/docker-root" };

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
  });
});

afterEach(async () => {
  await app.close();
});

async function join(workspaceId: string, role: Role): Promise<Person> {
  const person = await newPerson(database);
  await database.asOwner((owner) =>
    owner.insert(membership).values({ workspaceId, userId: person.userId, role }),
  );
  return person;
}

async function setup() {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  return { workspaceId, projectId, owner };
}
type Team = Awaited<ReturnType<typeof setup>>;

interface Call {
  readonly by?: Person;
  readonly path?: string;
  readonly payload?: object;
}

function call(
  team: Team,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  { by = team.owner, path = "", payload }: Call = {},
) {
  return app.inject({
    method,
    url: `/v1/workspaces/${team.workspaceId}/projects/${team.projectId}/tasks${path}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": by.secret },
    ...(payload === undefined ? {} : { payload }),
  });
}

const outcome = (response: Awaited<ReturnType<typeof call>>) =>
  response.statusCode < 300
    ? "ok"
    : `${response.statusCode} ${(response.json() as { error: string }).error}`;

interface TaskJson {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
}

async function create(team: Team, more: object = {}, by = team.owner): Promise<TaskJson> {
  const response = await call(team, "POST", { by, payload: { ...TASK, ...more } });
  expect(outcome(response)).toBe("ok");
  return response.json() as TaskJson;
}

const attempt = async (team: Team, more: object) =>
  outcome(await call(team, "POST", { payload: { ...TASK, ...more } }));

const list = async (team: Team) =>
  ((await call(team, "GET")).json() as { items: TaskJson[] }).items;

describe("crear y ver", () => {
  it("un editor crea una tarea y queda apuntado quién", async () => {
    const team = await setup();
    const editor = await join(team.workspaceId, "editor");
    await create(team, { assigneeId: editor.userId }, editor);
    const { assigneeId: _, ...rest } = TASK;
    expect(await list(team)).toMatchObject([
      {
        ...rest,
        state: "pending",
        assignee: { userId: editor.userId, name: "Persona" },
        author: "Persona",
      },
    ]);
  });

  it("salen primero las más nuevas", async () => {
    const team = await setup();
    await create(team, { title: "Primera" });
    await create(team, { title: "Segunda" });
    expect((await list(team)).map((task) => task.title)).toStrictEqual(["Segunda", "Primera"]);
  });

  it("un aviso no tiene dos tareas sin cerrar, pero sí otra después", async () => {
    const team = await setup();
    const { id } = await create(team, PROBLEM);
    expect(await attempt(team, PROBLEM)).toBe("409 already_exists");
    await call(team, "PATCH", { path: `/${id}`, payload: { state: "done" } });
    await create(team, PROBLEM);
    const reopened = await call(team, "PATCH", { path: `/${id}`, payload: { state: "doing" } });
    expect(outcome(reopened)).toBe("409 already_exists");
  });

  it("no caben más de las que admite el proyecto", async () => {
    const team = await setup();
    const { workspaceId, projectId } = team;
    const row = { workspaceId, projectId, kind: "request" as const, title: "Pedido" };
    await database.asOwner((owner) =>
      owner.insert(projectTask).values(Array.from({ length: MAX_TASKS_PER_PROJECT }, () => row)),
    );
    expect(await attempt(team, {})).toBe("409 quota_exceeded");
  });

  it.each([
    [
      "una clave en el texto",
      { detail: `la clave es ghp_${"a1".repeat(18)}` },
      "422 contains_secret",
    ],
    ["una clave en el título", { title: `AKIA${"A1".repeat(8)}` }, "422 contains_secret"],
    ["un aviso en un pedido", { ruleId: "deployment/docker-root" }, "400 bad_request"],
    ["un título vacío", { title: " " }, "400 bad_request"],
    ["un título con dos líneas", { title: "a\nb" }, "400 bad_request"],
    ["un carácter de control", { detail: "a\u0000b" }, "400 bad_request"],
    ["un control de dirección", { detail: "a\u202Eb" }, "400 bad_request"],
    ["medio carácter", { pieces: [{ id: "a", name: "a\uD800b" }] }, "400 bad_request"],
    ["demasiado texto", { detail: "a".repeat(5001) }, "400 bad_request"],
  ])("rechaza %s", async (_name, more, expected) => {
    const team = await setup();
    expect(await attempt(team, more)).toBe(expected);
    expect(await list(team)).toStrictEqual([]);
  });
});

describe("cambiar y borrar", () => {
  it("cambia solo lo que se manda", async () => {
    const team = await setup();
    const { id } = await create(team);
    const response = await call(team, "PATCH", {
      path: `/${id}`,
      payload: { state: "doing", priority: "low" },
    });
    expect(response.json()).toMatchObject({
      title: TASK.title,
      detail: TASK.detail,
      state: "doing",
      priority: "low",
    });
    const secret = await call(team, "PATCH", {
      path: `/${id}`,
      payload: { detail: `ghp_${"a1".repeat(18)}` },
    });
    expect(outcome(secret)).toBe("422 contains_secret");
    expect(outcome(await call(team, "PATCH", { path: `/${id}`, payload: {} }))).toBe(
      "400 bad_request",
    );
  });

  it("borra la tarea, y después ya no existe", async () => {
    const team = await setup();
    const path = `/${(await create(team)).id}`;
    expect(outcome(await call(team, "DELETE", { path }))).toBe("ok");
    expect(outcome(await call(team, "DELETE", { path }))).toBe("404 not_found");
    expect(outcome(await call(team, "PATCH", { path, payload: { state: "done" } }))).toBe(
      "404 not_found",
    );
  });

  it("el responsable es un miembro, y al sacarlo la tarea se queda sin él", async () => {
    const team = await setup();
    const editor = await join(team.workspaceId, "editor");
    const stranger = await newPerson(database);
    expect(await attempt(team, { assigneeId: stranger.userId })).toBe("422 not_a_member");
    const { id } = await create(team, { assigneeId: editor.userId });
    const moved = await call(team, "PATCH", {
      path: `/${id}`,
      payload: { assigneeId: stranger.userId },
    });
    expect(outcome(moved)).toBe("422 not_a_member");
    await removeMember(database.db, team.workspaceId, editor.userId);
    expect(await list(team)).toMatchObject([{ id, assignee: null }]);
  });

  it("borrar el proyecto borra sus tareas", async () => {
    const team = await setup();
    await create(team);
    await deleteProject(database.db, team.workspaceId, team.projectId);
    expect(outcome(await call(team, "GET"))).toBe("404 not_found");
  });
});

describe("quién puede", () => {
  it("un lector ve las tareas, pero no las crea, cambia ni borra", async () => {
    const team = await setup();
    const path = `/${(await create(team)).id}`;
    const by = await join(team.workspaceId, "viewer");
    const responses = await Promise.all([
      call(team, "GET", { by }),
      call(team, "POST", { by, payload: TASK }),
      call(team, "PATCH", { by, path, payload: { state: "done" } }),
      call(team, "DELETE", { by, path }),
    ]);
    expect(responses.map(outcome)).toStrictEqual([
      "ok",
      "403 forbidden",
      "403 forbidden",
      "403 forbidden",
    ]);
  });

  it("otro equipo no llega a una tarea ajena, ni por su propio proyecto", async () => {
    const [team, other] = [await setup(), await setup()];
    const path = `/${(await create(team)).id}`;
    const payload = { state: "done" };
    const responses = await Promise.all([
      call(team, "GET", { by: other.owner }),
      call(other, "PATCH", { path, payload }),
      call({ ...other, projectId: team.projectId }, "GET"),
      call({ ...other, projectId: team.projectId }, "POST", { payload: TASK }),
    ]);
    expect(responses.map(outcome)).toStrictEqual(Array(4).fill("404 not_found"));
  });

  it("un token no lee ni crea tareas", async () => {
    const team = await setup();
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const url = `/v1/workspaces/${team.workspaceId}/projects/${team.projectId}/tasks`;
    const headers = { authorization: `Bearer ${token}` };
    const responses = await Promise.all([
      app.inject({ url, headers }),
      app.inject({ method: "POST", url, headers, payload: TASK }),
    ]);
    expect(responses.map((response) => response.statusCode)).toStrictEqual([403, 403]);
  });
});
