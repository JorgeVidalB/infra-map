import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import { analysisJob, githubRepository, membership, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { createToken } from "../domain/tokens.ts";
import { GithubError } from "../github/http.ts";
import type { StartResult } from "../github/starter.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Crear un proyecto desde cero (ADR-063). Lo que se escribe en GitHub se prueba en `github/starter.test.ts`.

const PIECES = { web: true, api: "api-python" };

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let asked: { repo: object; pieces: object }[];
let result: StartResult | GithubError;

const build = (withStarter = true) =>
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
      starter: withStarter
        ? {
            start: async (repo, pieces) => {
              asked.push({ repo, pieces });
              if (result instanceof GithubError) throw result;
              return result;
            },
          }
        : undefined,
    },
    jobs: {
      opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
      launcher: { run: async () => "exited" },
      checks: { read: async () => ({ allowed: true, items: [] }) },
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
  result = { ok: true };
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
  const { id: projectId } = await createProject(database.db, workspaceId, "tienda");
  await database.asOwner((db) =>
    db.insert(githubRepository).values({
      workspaceId,
      projectId,
      githubId: 5,
      installationId: 1,
      editorInstallationId,
      fullName: "nova/tienda",
    }),
  );
  return { workspaceId, projectId, owner };
}
type Team = Awaited<ReturnType<typeof setup>>;

const post = (workspaceId: string, path: string, payload: object, by: Person) =>
  app.inject({
    method: "POST",
    url: `/v1/workspaces/${workspaceId}${path}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": by.secret },
    payload,
  });
const start = (team: Team, payload: object = PIECES, by = team.owner) =>
  post(team.workspaceId, `/projects/${team.projectId}/start`, payload, by);

const jobsOf = ({ projectId }: Team) =>
  database.asOwner((db) =>
    db.select({ id: analysisJob.id }).from(analysisJob).where(eq(analysisJob.projectId, projectId)),
  );

const outcome = (response: Awaited<ReturnType<typeof post>>) =>
  response.statusCode < 300
    ? "ok"
    : `${response.statusCode} ${(response.json() as { error: string }).error}`;

describe("crear un proyecto desde cero", () => {
  it("la vista previa enseña los archivos sin hablar con GitHub", async () => {
    const team = await setup();
    const response = await post(team.workspaceId, "/start/preview", PIECES, team.owner);
    const { files } = response.json() as { files: string[] };
    expect(files).toEqual(
      expect.arrayContaining(["README.md", "web/package.json", "api/pyproject.toml"]),
    );
    expect(asked).toStrictEqual([]);
  });

  it("llena el repositorio del proyecto y pide su mapa", async () => {
    const team = await setup();
    expect(outcome(await start(team))).toBe("ok");
    expect(asked).toStrictEqual([{ repo: { githubId: 5, installationId: 7 }, pieces: PIECES }]);
    expect(await jobsOf(team)).toHaveLength(1);
  });

  it.each([
    [{ web: false, api: null }, "422 invalid_piece"],
    [{ web: true, api: "web-react" }, "400 bad_request"],
    [{ web: true }, "400 bad_request"],
  ])("no acepta %j", async (pieces, expected) => {
    const team = await setup();
    expect(outcome(await start(team, pieces))).toBe(expected);
    expect(outcome(await post(team.workspaceId, "/start/preview", pieces, team.owner))).toBe(
      expected,
    );
    expect(asked).toStrictEqual([]);
  });

  it("si ya tiene algo o GitHub falla, lo dice y no pide el mapa", async () => {
    const team = await setup();
    result = { ok: false, problem: "repository_not_empty" };
    expect(outcome(await start(team))).toBe("409 repository_not_empty");
    result = new GithubError("unavailable");
    expect(outcome(await start(team))).toBe("503 service_unavailable");
    expect(await jobsOf(team)).toStrictEqual([]);
    result = { ok: true };
    expect(outcome(await start(team))).toBe("ok");
  });

  it("si quitaron el permiso, hay que activarlo otra vez", async () => {
    const team = await setup();
    result = { ok: false, problem: "editing_disabled" };
    expect(outcome(await start(team))).toBe("409 editing_disabled");
    result = { ok: true };
    expect(outcome(await start(team))).toBe("409 editing_disabled");
    expect(asked).toHaveLength(1);
  });

  it("solo puede un dueño de ese workspace, y con el permiso activado", async () => {
    const [team, other, inactive] = [await setup(), await setup(), await setup(null)];
    const editor = await join(team.workspaceId, "editor");
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const byToken = app.inject({
      method: "POST",
      url: `/v1/workspaces/${team.workspaceId}/projects/${team.projectId}/start`,
      headers: { authorization: `Bearer ${token}` },
      payload: PIECES,
    });
    const results = await Promise.all([
      start(team, PIECES, editor),
      byToken,
      start(team, PIECES, other.owner),
      start({ ...other, projectId: team.projectId }),
      start(inactive),
    ]);
    expect(results.map(outcome)).toStrictEqual([
      "403 forbidden",
      "403 forbidden",
      "404 not_found",
      "404 not_found",
      "409 editing_disabled",
    ]);
    expect(asked).toStrictEqual([]);
  });
});

it("sin esta parte, no hay rutas", async () => {
  await app.close();
  app = build(false);
  const team = await setup();
  expect((await start(team)).statusCode).toBe(404);
});
