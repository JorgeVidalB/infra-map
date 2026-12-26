import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import {
  analysisRun,
  githubRepository,
  mapProposal,
  membership,
  type RepositoryCheck,
  type Role,
} from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { createToken } from "../domain/tokens.ts";
import { GithubError } from "../github/http.ts";
import type { NewProposal, ProposeResult } from "../github/proposals.ts";
import type { PullState } from "../github/pulls.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { type FakeGithub, fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Proponer cambios del mapa (ADR-060). Lo que se escribe en GitHub se prueba en
// `github/proposals.test.ts`.

const COMMIT = "a".repeat(40);
const CI: RepositoryCheck = {
  id: 1,
  name: "CI",
  state: "ok",
  runId: 9,
  at: "2026-12-25T10:00:00Z",
};
const EDITS = [
  { id: "app:web", name: "Tienda" },
  { id: "app:docs", hide: true },
];

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let editorGithub: FakeGithub;
let proposed: { repo: object; proposal: NewProposal }[];
let answer: () => ProposeResult;
let pullState: PullState;
let branches: (string | undefined)[];

const build = (withEditor = true) =>
  buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    editor: withEditor
      ? {
          client: editorGithub.client,
          proposer: {
            propose: async (repo, proposal) => {
              proposed.push({ repo, proposal });
              return answer();
            },
            stateOf: async () => pullState,
          },
        }
      : undefined,
    jobs: {
      opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
      launcher: { run: async () => "exited" },
      checks: {
        read: async (_repo, branch) => {
          branches.push(branch);
          return { allowed: true, items: [CI] };
        },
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
  editorGithub = fakeGithub();
  proposed = [];
  branches = [];
  pullState = "open";
  answer = () => ({ ok: true, number: 12 });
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

/** Un workspace con un proyecto, su repositorio y un mapa. */
async function setup(editorInstallationId: number | null = 7) {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  const repo = { workspaceId, projectId, githubId: 5, installationId: 1, editorInstallationId };
  const analysisId = await database.asOwner(async (db) => {
    await db.insert(githubRepository).values({ ...repo, fullName: "nova/web" });
    const [map] = await db
      .insert(analysisRun)
      .values({
        workspaceId,
        projectId,
        schemaVersion: "0.4.0",
        graph: { nodes: [{ id: "app:web" }, { id: "app:docs" }] },
        sizeBytes: 2,
        sha256: "a".repeat(64),
        commitSha: COMMIT,
      })
      .returning({ id: analysisRun.id });
    return map!.id;
  });
  return { workspaceId, projectId, analysisId, owner };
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

const propose = (team: Team, edits: object[] = EDITS, by = team.owner, more = {}) =>
  call(by, "POST", `${team.workspaceId}/projects/${team.projectId}/proposals`, {
    analysisId: team.analysisId,
    edits,
    ...more,
  });

const refresh = (team: Team, by = team.owner) =>
  call(by, "POST", `${team.workspaceId}/projects/${team.projectId}/proposals/refresh`);

interface Editing {
  enabled: boolean;
  projects: string[];
  items: Record<string, unknown>[];
}
const list = async (team: Team, by = team.owner) =>
  (await call(by, "GET", `${team.workspaceId}/proposals`)).json() as Editing;

const outcome = (response: Awaited<ReturnType<typeof call>>) =>
  response.statusCode === 204
    ? "ok"
    : `${response.statusCode} ${(response.json() as { error: string }).error}`;

describe("proponer", () => {
  it("un editor propone, y queda apuntado quién y qué", async () => {
    const team = await setup();
    const editor = await join(team.workspaceId, "editor");
    expect(await list(team)).toStrictEqual({
      enabled: true,
      projects: [team.projectId],
      items: [],
    });
    expect(outcome(await propose(team, EDITS, editor))).toBe("ok");
    expect(proposed).toMatchObject([
      {
        repo: { githubId: 5, installationId: 7 },
        proposal: { edits: EDITS, mapCommit: COMMIT },
      },
    ]);
    expect((await list(team)).items).toMatchObject([
      {
        projectId: team.projectId,
        state: "open",
        url: "https://github.com/nova/web/pull/12",
        edits: EDITS,
        checks: [],
        author: "Persona",
      },
    ]);
  });

  it("solo una a la vez; una que no acabó de crearse deja de contar", async () => {
    const team = await setup();
    await propose(team);
    expect(outcome(await propose(team))).toBe("409 proposal_open");
    const age = (minutes: number) =>
      database.asOwner((db) =>
        db
          .update(mapProposal)
          .set({
            state: "creating",
            number: null,
            createdAt: sql`now() - make_interval(mins => ${minutes})`,
          })
          .where(eq(mapProposal.projectId, team.projectId)),
      );
    await age(1);
    expect(outcome(await propose(team))).toBe("409 proposal_open");
    await age(6);
    expect(outcome(await propose(team))).toBe("ok");
  });

  it("dos a la vez: solo llega una a GitHub", async () => {
    const team = await setup();
    const both = await Promise.all([propose(team), propose(team)]);
    expect(both.map(outcome).toSorted()).toStrictEqual(["409 proposal_open", "ok"]);
    expect(proposed).toHaveLength(1);
  });

  it.each([
    ["editing_disabled", "409 editing_disabled"],
    ["map_outdated", "409 map_outdated"],
    ["invalid_file", "422 invalid_file"],
    ["no_changes", "422 no_changes"],
  ] as const)("si no se puede (%s), lo dice y no deja nada", async (problem, expected) => {
    const team = await setup();
    answer = () => ({ ok: false, problem });
    expect(outcome(await propose(team))).toBe(expected);
    const { items, projects } = await list(team);
    expect(items).toStrictEqual([]);
    expect(projects).toHaveLength(problem === "editing_disabled" ? 0 : 1);
  });

  it("si GitHub falla, responde 503 y se puede repetir", async () => {
    const team = await setup();
    answer = () => {
      throw new GithubError("unavailable");
    };
    expect(outcome(await propose(team))).toBe("503 service_unavailable");
    answer = () => ({ ok: true, number: 12 });
    expect(outcome(await propose(team))).toBe("ok");
  });

  it("no acepta piezas que no están en el mapa ni cambios mezclados", async () => {
    const team = await setup();
    expect(outcome(await propose(team, [{ id: "app:otra", name: "A" }]))).toBe("422 invalid_edit");
    const mixed = [{ id: "app:web", name: "A", hide: true }];
    expect(outcome(await propose(team, mixed))).toBe("422 invalid_edit");
    expect((await propose(team, [])).statusCode).toBe(400);
    expect(proposed).toStrictEqual([]);
  });

  it("sin activarlo no se puede", async () => {
    const team = await setup(null);
    expect(outcome(await propose(team))).toBe("409 editing_disabled");
    expect((await list(team)).projects).toStrictEqual([]);
  });

  it("no pueden quien solo mira, un token ni otro workspace", async () => {
    const [team, other] = [await setup(), await setup()];
    const viewer = await join(team.workspaceId, "viewer");
    expect(outcome(await propose(team, EDITS, viewer))).toBe("403 forbidden");
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const byToken = await app.inject({
      method: "POST",
      url: `/v1/workspaces/${team.workspaceId}/projects/${team.projectId}/proposals`,
      headers: { authorization: `Bearer ${token}` },
      payload: { analysisId: team.analysisId, edits: EDITS },
    });
    expect(byToken.statusCode).toBe(403);
    expect(outcome(await propose(team, EDITS, other.owner))).toBe("404 not_found");
    const crossed = { ...other, projectId: team.projectId };
    expect(outcome(await propose(crossed))).toBe("404 not_found");
    // El mapa de otro proyecto tampoco vale.
    expect(outcome(await propose({ ...other, analysisId: team.analysisId }))).toBe("404 not_found");
    expect(proposed).toStrictEqual([]);
  });
});

describe("seguir el PR", () => {
  it("guarda su estado y sus comprobaciones, y al terminar deja proponer otra vez", async () => {
    const team = await setup();
    expect(outcome(await refresh(team))).toBe("ok");
    expect(branches).toStrictEqual([]);
    await propose(team);
    expect(outcome(await refresh(team))).toBe("ok");
    expect(branches).toStrictEqual([`infra-map/${proposed[0]?.proposal.id}`]);
    expect((await list(team)).items).toMatchObject([
      {
        state: "open",
        checks: [{ name: "CI", url: "https://github.com/nova/web/actions/runs/9" }],
      },
    ]);
    pullState = "merged";
    await refresh(team);
    expect((await list(team)).items).toMatchObject([{ state: "merged" }]);
    expect(outcome(await propose(team))).toBe("ok");
    expect((await list(team)).items).toMatchObject([{ state: "open" }]);
  });

  it("si quitaron el permiso, hay que activarlo otra vez", async () => {
    const team = await setup();
    await propose(team);
    pullState = "disabled";
    expect(outcome(await refresh(team))).toBe("409 editing_disabled");
    expect(await list(team)).toMatchObject({ projects: [], items: [{ state: "open" }] });
  });
});

async function activate(team: Team, by = team.owner) {
  const started = await call(by, "POST", `${team.workspaceId}/github/edits`, { install: false });
  const flow = started.cookies.find((cookie) => cookie.name === "__Host-im_github")?.value ?? "";
  return app.inject({
    method: "GET",
    url: `/v1/github/edits/callback?code=bueno&state=${flow.split(".")[0]}`,
    cookies: { "__Host-im_session": by.secret, "__Host-im_github": flow },
  });
}
const seenBy = (id: number, push: boolean) => {
  editorGithub.installations = [
    {
      id: 70,
      repositories: [{ id, full_name: "nova/web", private: true, permissions: { push } }],
    },
  ];
};

describe("activar", () => {
  it("solo en los repositorios conectados donde esa persona puede escribir", async () => {
    const team = await setup(null);
    seenBy(5, false);
    const response = await activate(team);
    expect(response.headers.location).toBe(
      `${WEB}/w/${team.workspaceId}/repositorios?cambios=listo`,
    );
    expect((await list(team)).projects).toStrictEqual([]);
    seenBy(6, true);
    await activate(team);
    expect((await list(team)).projects).toStrictEqual([]);
    seenBy(5, true);
    await activate(team);
    expect((await list(team)).projects).toStrictEqual([team.projectId]);
    await propose(team);
    expect(proposed[0]?.repo).toStrictEqual({ githubId: 5, installationId: 70 });
    expect(editorGithub.liveTokens.size).toBe(0);
  });

  it("solo un dueño, y no afecta a otros workspaces", async () => {
    const [team, other] = [await setup(null), await setup(null)];
    const editor = await join(team.workspaceId, "editor");
    const refused = await call(editor, "POST", `${team.workspaceId}/github/edits`, {
      install: false,
    });
    expect(refused.statusCode).toBe(403);
    seenBy(5, true);
    await activate(team);
    expect((await list(other)).projects).toStrictEqual([]);
  });
});

it("sin la segunda app, la lista lo dice y no hay rutas", async () => {
  await app.close();
  app = build(false);
  const team = await setup();
  expect(await list(team)).toStrictEqual({ enabled: false, projects: [], items: [] });
  expect((await propose(team)).statusCode).toBe(404);
  const start = await call(team.owner, "POST", `${team.workspaceId}/github/edits`, {
    install: false,
  });
  expect(start.statusCode).toBe(404);
});
