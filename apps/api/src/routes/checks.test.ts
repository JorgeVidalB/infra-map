import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { saveChecks } from "../db/checks.ts";
import { createProject } from "../db/projects.ts";
import {
  githubRepository,
  membership,
  repositoryChecks,
  type RepositoryCheck,
  type Role,
} from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import type { ChecksReader, ChecksResult } from "../github/checks.ts";
import { GithubError } from "../github/http.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Comprobaciones de GitHub de cada proyecto (ADR-059). Cómo se leen se prueba en `github/checks.test.ts`.

const AT = "2026-12-25T10:00:00Z";
const CI: RepositoryCheck = { id: 1, name: "CI", state: "failed", runId: 9, at: AT };

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let answer: () => ChecksResult;

const build = (checks: ChecksReader | undefined) =>
  buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    jobs: {
      opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
      launcher: { run: async () => "exited" },
      checks,
    },
  });

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  answer = () => ({ allowed: true, items: [CI] });
  app = build({ read: async () => answer() });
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

/** Un workspace con un proyecto y su repositorio. */
async function setup() {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  const repo = { workspaceId, projectId, githubId: 5, installationId: 1 };
  await database.asOwner((db) =>
    db.insert(githubRepository).values({ ...repo, fullName: "nova/web" }),
  );
  return { ...repo, owner };
}

function call(person: Person, method: "GET" | "POST", url: string) {
  return app.inject({
    method,
    url: `/v1/workspaces/${url}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": person.secret },
  });
}

const update = (
  { workspaceId, projectId }: { workspaceId: string; projectId: string },
  by: Person,
) => call(by, "POST", `${workspaceId}/projects/${projectId}/checks`);

const list = async (workspaceId: string, by: Person) =>
  (await call(by, "GET", `${workspaceId}/checks`)).json() as {
    enabled: boolean;
    items: { checkedAt: string }[];
  };

it("las lee al pedirlo, las sustituye y enlaza a GitHub", async () => {
  const team = await setup();
  expect(await list(team.workspaceId, team.owner)).toStrictEqual({ enabled: true, items: [] });
  expect((await update(team, team.owner)).statusCode).toBe(204);
  const { items } = await list(team.workspaceId, team.owner);
  const url = "https://github.com/nova/web/actions/runs/9";
  expect(items).toStrictEqual([
    {
      projectId: team.projectId,
      allowed: true,
      checkedAt: items[0]?.checkedAt,
      checks: [{ id: 1, name: "CI", state: "failed", at: AT, url }],
    },
  ]);
  answer = () => ({ allowed: false });
  await update(team, team.owner);
  expect((await list(team.workspaceId, team.owner)).items).toMatchObject([
    { allowed: false, checks: [] },
  ]);
});

it("si GitHub falla, responde 503 y conserva lo último", async () => {
  const team = await setup();
  await update(team, team.owner);
  answer = () => {
    throw new GithubError("unavailable");
  };
  expect((await update(team, team.owner)).statusCode).toBe(503);
  expect((await list(team.workspaceId, team.owner)).items).toMatchObject([
    { checks: [{ name: "CI" }] },
  ]);
});

it("quien solo mira no las pide, y nadie ve las de otro workspace", async () => {
  const [team, other] = [await setup(), await setup()];
  await update(team, team.owner);
  const viewer = await join(team.workspaceId, "viewer");
  expect((await update(team, viewer)).statusCode).toBe(403);
  expect((await list(team.workspaceId, viewer)).items).toHaveLength(1);
  const crossed = { workspaceId: other.workspaceId, projectId: team.projectId };
  expect((await update(crossed, other.owner)).statusCode).toBe(404);
  expect((await call(other.owner, "GET", `${team.workspaceId}/checks`)).statusCode).toBe(404);
  expect((await list(other.workspaceId, other.owner)).items).toStrictEqual([]);
});

it("con el permiso retirado no se piden ni se enseñan las viejas", async () => {
  const team = await setup();
  await update(team, team.owner);
  await database.asOwner((db) =>
    db
      .update(githubRepository)
      .set({ access: "removed" })
      .where(eq(githubRepository.projectId, team.projectId)),
  );
  expect((await update(team, team.owner)).statusCode).toBe(404);
  expect((await list(team.workspaceId, team.owner)).items).toStrictEqual([]);
});

it("no guarda nada si lo desconectaron o lo cambiaron mientras se preguntaba", async () => {
  const team = await setup();
  await saveChecks(database.db, { ...team, installationId: 2 }, { allowed: true, items: [CI] });
  await database.asOwner((db) =>
    db.delete(githubRepository).where(eq(githubRepository.projectId, team.projectId)),
  );
  await saveChecks(database.db, team, { allowed: true, items: [CI] });
  const rows = await database.asOwner((db) =>
    db.select().from(repositoryChecks).where(eq(repositoryChecks.projectId, team.projectId)),
  );
  expect(rows).toStrictEqual([]);
});

it("sin lector, la lista lo dice y no hay ruta para pedirlas", async () => {
  await app.close();
  app = build(undefined);
  const team = await setup();
  expect(await list(team.workspaceId, team.owner)).toStrictEqual({ enabled: false, items: [] });
  expect((await update(team, team.owner)).statusCode).toBe(404);
});
