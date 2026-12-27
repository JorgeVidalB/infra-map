import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { endFix } from "../db/fixes.ts";
import { createProject } from "../db/projects.ts";
import {
  alertFix,
  analysisRun,
  githubRepository,
  membership,
  projectTask,
  type Role,
} from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { GithubError } from "../github/http.ts";
import type { PullReader } from "../github/pulls.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// El cambio de GitHub que resuelve una tarea (ADR-064).

const RULE = "security/tls-verification-disabled";
const TASK = {
  kind: "request",
  title: "Cambiar el nombre",
  detail: "",
  priority: "normal",
  pieces: [],
  ruleId: null,
  assigneeId: null,
};
type States = Awaited<ReturnType<PullReader["statesOf"]>>;

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let states: () => States;
let asked: (readonly number[])[];
let proposed: number;

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  asked = [];
  proposed = 12;
  states = () => new Map([[12, "open"]]);
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    editor: {
      client: fakeGithub().client,
      proposer: {
        propose: async () => ({ ok: true, number: proposed }),
        stateOf: async () => "open",
      },
      pieces: {
        check: async () => ({ ok: true, value: null }),
        propose: async () => ({ ok: true, value: proposed }),
        stateOf: async () => "open",
      },
      pulls: {
        statesOf: async (_repo, numbers) => {
          asked.push(numbers);
          return states();
        },
      },
    },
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

async function setup(editorInstallationId: number | null = 7) {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  const analysisId = await database.asOwner(async (db) => {
    await db.insert(githubRepository).values({
      workspaceId,
      projectId,
      githubId: 5,
      installationId: 1,
      editorInstallationId,
      fullName: "nova/web",
    });
    const [map] = await db
      .insert(analysisRun)
      .values({
        workspaceId,
        projectId,
        schemaVersion: "0.4.0",
        graph: { nodes: [{ id: "app:web", name: "web" }] },
        sizeBytes: 2,
        sha256: "a".repeat(64),
        commitSha: "a".repeat(40),
      })
      .returning({ id: analysisRun.id });
    return map!.id;
  });
  return { workspaceId, projectId, analysisId, owner };
}
type Team = Awaited<ReturnType<typeof setup>>;

function call(
  { workspaceId, projectId, owner }: Team,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  payload?: object,
  by = owner,
) {
  return app.inject({
    method,
    url: `/v1/workspaces/${workspaceId}/projects/${projectId}/${path}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": by.secret },
    ...(payload === undefined ? {} : { payload }),
  });
}

interface View {
  readonly id: string;
  readonly state: string;
  readonly pull: { number: number; state: string; url: string } | null;
}

const create = async (team: Team, task: object = TASK) =>
  (await call(team, "POST", "tasks", task)).json<View>().id;
const read = async (team: Team, id: string) =>
  (await call(team, "GET", "tasks")).json<{ items: View[] }>().items.find((x) => x.id === id)!;
const link = (team: Team, id: string, number = 12, by = team.owner) =>
  call(team, "PUT", `tasks/${id}/pull`, { number }, by);
const refresh = (team: Team) => call(team, "POST", "tasks/refresh");
const propose = (team: Team, taskId?: string) =>
  call(team, "POST", "proposals", {
    analysisId: team.analysisId,
    edits: [{ id: "app:web", name: "Tienda" }],
    ...(taskId === undefined ? {} : { taskId }),
  });

describe("el cambio que resuelve una tarea (ADR-064)", () => {
  it("un cambio del mapa hecho desde la tarea la pone en curso; aceptado, por comprobar", async () => {
    const team = await setup();
    const [id, other] = [await create(team), await create(team)];
    expect((await propose(team, id)).statusCode).toBe(204);
    expect(await read(team, id)).toMatchObject({
      state: "doing",
      pull: { number: 12, state: "open", url: "https://github.com/nova/web/pull/12" },
    });
    expect(await read(team, other)).toMatchObject({ state: "pending", pull: null });

    states = () => new Map([[12, "merged"]]);
    expect((await refresh(team)).statusCode).toBe(204);
    expect(await read(team, id)).toMatchObject({ state: "review", pull: { state: "merged" } });
    // Ya no queda nada abierto que mirar.
    expect((await refresh(team)).statusCode).toBe(204);
    expect(asked).toEqual([[12]]);
  });

  it("una pieza nueva se enlaza igual", async () => {
    const team = await setup();
    const id = await create(team);
    const piece = { template: "web-react", name: "blog", folder: "", taskId: id };
    expect((await call(team, "POST", "pieces", piece)).statusCode).toBe(204);
    expect((await read(team, id)).pull).toMatchObject({ state: "open" });
  });

  it("no propone nada con una tarea de otro proyecto", async () => {
    const [team, other] = [await setup(), await setup()];
    const id = await create(other);
    expect((await propose(team, id)).statusCode).toBe(404);
    expect((await propose(team)).statusCode).toBe(204);
  });

  it("el arreglo de un aviso se enlaza con la tarea sin cerrar de ese aviso", async () => {
    const team = await setup();
    const problem = { ...TASK, kind: "problem", ruleId: RULE };
    const closed = await create(team, problem);
    await call(team, "PATCH", `tasks/${closed}`, { state: "discarded" });
    const id = await create(team, problem);
    const [fix] = await database.asOwner((db) =>
      db
        .insert(alertFix)
        .values({
          workspaceId: team.workspaceId,
          projectId: team.projectId,
          ruleId: RULE,
          commitSha: "a".repeat(40),
          files: [],
          secretHash: "b".repeat(64),
        })
        .returning({ id: alertFix.id }),
    );
    await endFix(
      database.db,
      { workspaceId: team.workspaceId, id: fix!.id },
      { number: 30, files: [] },
    );
    expect(await read(team, id)).toMatchObject({ state: "doing", pull: { number: 30 } });
    expect(await read(team, closed)).toMatchObject({ state: "discarded", pull: null });
  });

  it("enlaza un cambio ajeno por su número, y lo quita", async () => {
    const team = await setup();
    const id = await create(team);
    states = () => new Map([[8, "merged"]]);
    const linked = await link(team, id, 8);
    expect(linked.statusCode).toBe(200);
    expect(linked.json()).toMatchObject({ state: "review", pull: { number: 8, state: "merged" } });
    const removed = await call(team, "DELETE", `tasks/${id}/pull`);
    expect(removed.json()).toMatchObject({ state: "pending", pull: null });
  });

  it("quitar el cambio de una tarea cerrada no la reabre", async () => {
    const team = await setup();
    const id = await create(team);
    await link(team, id);
    await call(team, "PATCH", `tasks/${id}`, { state: "done" });
    const removed = await call(team, "DELETE", `tasks/${id}/pull`);
    expect(removed.json()).toMatchObject({ state: "done", pull: null });
  });

  it("uno cerrado sin aceptar no cambia el estado de la tarea", async () => {
    const team = await setup();
    const id = await create(team);
    await link(team, id);
    states = () => new Map([[12, "closed"]]);
    await refresh(team);
    expect(await read(team, id)).toMatchObject({ state: "doing", pull: { state: "closed" } });
  });

  it("no reabre una tarea que una persona cerró", async () => {
    const team = await setup();
    const id = await create(team);
    await link(team, id);
    await call(team, "PATCH", `tasks/${id}`, { state: "done" });
    states = () => new Map([[12, "merged"]]);
    await refresh(team);
    expect(await read(team, id)).toMatchObject({ state: "done", pull: { state: "merged" } });
  });

  it("explica un número que no existe, y no lo guarda", async () => {
    const team = await setup();
    const id = await create(team);
    const response = await link(team, id, 99);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: "pull_not_found" });
    expect((await read(team, id)).pull).toBeNull();
    for (const number of [0, 1.5, 3e9]) {
      // oxlint-disable-next-line no-await-in-loop -- cada petición aparte
      expect((await link(team, id, number)).statusCode).toBe(400);
    }
  });

  it("sin permiso para preguntar en GitHub lo dice y lo apunta", async () => {
    const without = await setup(null);
    expect((await link(without, await create(without))).json()).toMatchObject({
      error: "editing_disabled",
    });
    expect((await refresh(without)).statusCode).toBe(204);
    expect(asked).toEqual([]);

    const team = await setup();
    const id = await create(team);
    states = () => undefined;
    expect((await link(team, id)).statusCode).toBe(409);
    const [repo] = await database.asOwner((db) =>
      db.select().from(githubRepository).where(eq(githubRepository.projectId, team.projectId)),
    );
    expect(repo?.editorInstallationId).toBeNull();
  });

  it("si GitHub no contesta, responde 503", async () => {
    const team = await setup();
    const id = await create(team);
    await link(team, id);
    states = () => {
      throw new GithubError("unavailable");
    };
    expect((await refresh(team)).statusCode).toBe(503);
    expect((await link(team, id)).statusCode).toBe(503);
  });

  it("si el proyecto se conecta a otro repositorio, ese cambio ya no es suyo", async () => {
    const team = await setup();
    const id = await create(team);
    await link(team, id);
    await database.asOwner((db) =>
      db
        .update(githubRepository)
        .set({ githubId: 6, fullName: "nova/otra" })
        .where(eq(githubRepository.projectId, team.projectId)),
    );
    asked = [];
    expect((await refresh(team)).statusCode).toBe(204);
    expect(asked).toEqual([]);
    expect((await read(team, id)).pull).toBeNull();
  });

  it("solo quien puede escribir, y nunca en una tarea de otro workspace", async () => {
    const [team, other] = [await setup(), await setup()];
    const id = await create(team);
    const viewer = await join(team.workspaceId, "viewer");
    expect((await link(team, id, 12, viewer)).statusCode).toBe(403);
    expect((await call(team, "POST", "tasks/refresh", undefined, viewer)).statusCode).toBe(403);
    expect((await link(other, id)).statusCode).toBe(404);
    expect((await call(other, "DELETE", `tasks/${id}/pull`)).statusCode).toBe(404);
    const rows = await database.asOwner((db) =>
      db.select().from(projectTask).where(eq(projectTask.id, id)),
    );
    expect(rows[0]?.pullNumber).toBeNull();
  });
});
