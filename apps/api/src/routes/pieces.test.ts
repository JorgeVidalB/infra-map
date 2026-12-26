import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import { githubRepository, membership, pieceProposal, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { createToken } from "../domain/tokens.ts";
import { GithubError } from "../github/http.ts";
import type { PieceProblem } from "../github/pieces.ts";
import type { PullState } from "../github/pulls.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Añadir piezas (ADR-062). Lo que se escribe en GitHub se prueba en `github/pieces.test.ts`.

const PIECE = { template: "api-go", name: "pagos", folder: "apps" };

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let asked: { repo: object; piece: object }[];
let problem: PieceProblem | undefined;
let down: boolean;
let pullState: PullState;

function answer<T>(value: T) {
  if (down) throw new GithubError("unavailable");
  return problem === undefined ? { ok: true as const, value } : { ok: false as const, problem };
}

const build = (withPieces = true) =>
  buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    editor: {
      client: fakeGithub().client,
      proposer: {
        propose: async () => ({ ok: false, problem: "no_changes" }),
        stateOf: async () => "open",
      },
      pieces: withPieces
        ? {
            check: async () => answer(null),
            propose: async (repo, piece) => {
              asked.push({ repo, piece });
              return answer(12);
            },
            stateOf: async () => pullState,
          }
        : undefined,
    },
    jobs: {
      opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
      launcher: { run: async () => "exited" },
      checks: {
        read: async () => ({
          allowed: true,
          items: [{ id: 1, name: "CI", state: "ok", runId: 9, at: "2026-12-26T10:00:00Z" }],
        }),
      },
    },
  });

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  asked = [];
  problem = undefined;
  down = false;
  pullState = "open";
  app = build();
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
  await database.asOwner((db) =>
    db.insert(githubRepository).values({
      workspaceId,
      projectId,
      githubId: 5,
      installationId: 1,
      editorInstallationId,
      fullName: "nova/web",
    }),
  );
  return { workspaceId, projectId, owner };
}
type Team = Awaited<ReturnType<typeof setup>>;

function call(person: Person, method: "GET" | "POST", url: string, payload?: object) {
  return app.inject({
    method,
    url: `/v1/workspaces/${url}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": person.secret },
    ...(payload === undefined ? {} : { payload }),
  });
}

const post = (team: Team, action: string, payload?: object, by = team.owner) =>
  call(by, "POST", `${team.workspaceId}/projects/${team.projectId}/pieces${action}`, payload);
const propose = (team: Team, more = {}, by = team.owner) =>
  post(team, "", { ...PIECE, ...more }, by);

const list = async (team: Team) =>
  (await call(team.owner, "GET", `${team.workspaceId}/pieces`)).json() as {
    enabled: boolean;
    items: Record<string, unknown>[];
  };

const outcome = (response: Awaited<ReturnType<typeof call>>) =>
  response.statusCode < 300
    ? "ok"
    : `${response.statusCode} ${(response.json() as { error: string }).error}`;

describe("proponer una pieza", () => {
  it("la vista previa enseña los archivos y no deja nada", async () => {
    const team = await setup();
    const response = await post(team, "/preview", PIECE);
    expect(response.json()).toStrictEqual({
      path: "apps/pagos",
      files: expect.arrayContaining(["Dockerfile", "README.md", "go.mod", "main.go"]) as string[],
    });
    expect(asked).toStrictEqual([]);
    expect((await list(team)).items).toStrictEqual([]);
  });

  it("un editor propone, y queda apuntado quién y qué", async () => {
    const team = await setup();
    const editor = await join(team.workspaceId, "editor");
    expect(outcome(await propose(team, {}, editor))).toBe("ok");
    expect(asked).toMatchObject([{ repo: { githubId: 5, installationId: 7 }, piece: PIECE }]);
    expect(await list(team)).toMatchObject({
      enabled: true,
      items: [
        {
          ...PIECE,
          projectId: team.projectId,
          path: "apps/pagos",
          state: "open",
          url: "https://github.com/nova/web/pull/12",
          author: "Persona",
        },
      ],
    });
  });

  it("solo una a la vez; una que no acabó de crearse deja de contar", async () => {
    const team = await setup();
    const both = await Promise.all([propose(team), propose(team, { name: "avisos" })]);
    expect(both.map(outcome).toSorted()).toStrictEqual(["409 proposal_open", "ok"]);
    await database.asOwner((db) =>
      db
        .update(pieceProposal)
        .set({
          state: "creating",
          number: null,
          createdAt: sql`now() - interval '6 minutes'`,
        })
        .where(eq(pieceProposal.projectId, team.projectId)),
    );
    expect(outcome(await propose(team))).toBe("ok");
  });

  it.each([
    [{ name: "../fuera" }, "422 invalid_piece"],
    [{ name: "dist" }, "422 invalid_piece"],
    [{ folder: ".github" }, "422 invalid_piece"],
    [{ folder: "apps/../.." }, "422 invalid_piece"],
    [{ template: "otra" }, "400 bad_request"],
  ])("no acepta %j", async (more, expected) => {
    const team = await setup();
    expect(outcome(await propose(team, more))).toBe(expected);
    expect(outcome(await post(team, "/preview", { ...PIECE, ...more }))).toBe(expected);
    expect(asked).toStrictEqual([]);
  });

  it.each(["folder_taken", "js_workspace", "editing_disabled"] as const)(
    "si no se puede (%s), lo dice y no deja nada",
    async (reason) => {
      const team = await setup();
      problem = reason;
      expect(outcome(await post(team, "/preview", PIECE))).toBe(`409 ${reason}`);
      expect(outcome(await propose(team))).toBe(`409 ${reason}`);
      expect((await list(team)).items).toStrictEqual([]);
    },
  );

  it("si GitHub falla, responde 503 y se puede repetir", async () => {
    const team = await setup();
    down = true;
    expect(outcome(await post(team, "/preview", PIECE))).toBe("503 service_unavailable");
    expect(outcome(await propose(team))).toBe("503 service_unavailable");
    down = false;
    expect(outcome(await propose(team))).toBe("ok");
  });

  it("no pueden quien solo mira, un token, otro workspace ni sin activarlo", async () => {
    const [team, other, inactive] = [await setup(), await setup(), await setup(null)];
    const viewer = await join(team.workspaceId, "viewer");
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    for (const action of ["", "/preview"]) {
      const byToken = app.inject({
        method: "POST",
        url: `/v1/workspaces/${team.workspaceId}/projects/${team.projectId}/pieces${action}`,
        headers: { authorization: `Bearer ${token}` },
        payload: PIECE,
      });
      // oxlint-disable-next-line no-await-in-loop -- son dos rutas
      const results = await Promise.all([
        post(team, action, PIECE, viewer),
        byToken,
        post(team, action, PIECE, other.owner),
        post({ ...other, projectId: team.projectId }, action, PIECE),
        post(inactive, action, PIECE),
      ]);
      expect(results.map(outcome)).toStrictEqual([
        "403 forbidden",
        "403 forbidden",
        "404 not_found",
        "404 not_found",
        "409 editing_disabled",
      ]);
    }
    expect(asked).toStrictEqual([]);
  });
});

describe("seguir el PR", () => {
  it("guarda su estado y sus comprobaciones, y al terminar deja añadir otra", async () => {
    const team = await setup();
    expect(outcome(await post(team, "/refresh"))).toBe("ok");
    await propose(team);
    await post(team, "/refresh");
    expect((await list(team)).items).toMatchObject([
      {
        state: "open",
        checks: [{ name: "CI", url: "https://github.com/nova/web/actions/runs/9" }],
      },
    ]);
    pullState = "merged";
    await post(team, "/refresh");
    expect((await list(team)).items).toMatchObject([{ state: "merged" }]);
    expect(outcome(await propose(team, { name: "avisos" }))).toBe("ok");
    expect((await list(team)).items).toMatchObject([{ state: "open", name: "avisos" }]);
  });

  it("si quitaron el permiso, hay que activarlo otra vez", async () => {
    const team = await setup();
    await propose(team);
    pullState = "disabled";
    expect(outcome(await post(team, "/refresh"))).toBe("409 editing_disabled");
    expect(outcome(await post(team, "/refresh"))).toBe("409 editing_disabled");
  });
});

it("sin esta parte, la lista lo dice y no hay rutas", async () => {
  await app.close();
  app = build(false);
  const team = await setup();
  expect(await list(team)).toStrictEqual({ enabled: false, items: [] });
  expect((await propose(team)).statusCode).toBe(404);
});
