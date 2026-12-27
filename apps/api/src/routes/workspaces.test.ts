import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import {
  analysisJob,
  appUser,
  githubRepository,
  membership,
  projectTask,
  repositoryChecks,
  type Role,
  workspace,
} from "../db/schema.ts";
import { allowWorkspaces } from "../db/users.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { MAX_WORKSPACES_PER_OWNER } from "../domain/limits.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Un workspace por cliente (ADR-065, C1–C3).

const WEB = "https://web.example.com";
const MINE = "/v1/me/workspaces";

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

function call(
  person: Person | undefined,
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: object,
  origin = WEB,
) {
  return app.inject({
    method,
    url,
    headers: { origin },
    cookies: person ? { "__Host-im_session": person.secret } : {},
    ...(payload === undefined ? {} : { payload }),
  });
}

async function creator(): Promise<Person> {
  const person = await newPerson(database);
  await allowWorkspaces(database.db, person.userId, true);
  return person;
}

async function join(person: Person, workspaceId: string, role: Role) {
  await database.asOwner((db) =>
    db.insert(membership).values({ workspaceId, userId: person.userId, role }),
  );
}

async function summaryOf(person: Person) {
  const response = await call(person, "GET", `${MINE}/summary`);
  expect(response.statusCode).toBe(200);
  return response.json<{ items: { workspaceId: string }[] }>().items;
}

beforeAll(async () => {
  database = await testDatabase();
  app = buildApp({ logLevel: "silent", graphMaxBytes: 64 * 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
  });
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe("crear un workspace", () => {
  it("deja a quien lo crea como dueño, y sale en su sesión", async () => {
    const person = await creator();
    const response = await call(person, "POST", MINE, { name: "Panadería Sol" });
    expect(response.statusCode).toBe(201);
    const { id } = response.json<{ id: string }>();
    const session = await call(person, "GET", "/v1/auth/session");
    expect(session.json()).toMatchObject({
      user: { canCreateWorkspaces: true },
      workspaces: [{ id, name: "Panadería Sol", role: "owner" }],
    });
  });

  it("no deja a un dueño sin el permiso, ni después de quitárselo", async () => {
    const person = await newPerson(database);
    await join(person, await createWorkspace(database.db, "Recibido"), "owner");
    const denied = await call(person, "POST", MINE, { name: "Otro" });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ error: "workspaces_not_allowed" });
    await allowWorkspaces(database.db, person.userId, true);
    await allowWorkspaces(database.db, person.userId, false);
    expect((await call(person, "POST", MINE, { name: "Otro" })).statusCode).toBe(403);
  });

  it("exige sesión, el origen de la web y un nombre válido", async () => {
    const person = await creator();
    expect((await call(undefined, "POST", MINE, { name: "Uno" })).statusCode).toBe(401);
    const foreign = await call(person, "POST", MINE, { name: "Uno" }, "https://evil.example");
    expect(foreign.statusCode).toBe(403);
    expect((await call(person, "POST", MINE, { name: " " })).statusCode).toBe(400);
    expect((await call(person, "POST", MINE, { name: "x".repeat(101) })).statusCode).toBe(400);
  });

  it("tiene un máximo por dueño; ser miembro de otros no cuenta", async () => {
    const person = await creator();
    await join(person, await createWorkspace(database.db, "Ajeno"), "viewer");
    await database.asOwner(async (db) => {
      const rows = await db
        .insert(workspace)
        .values(
          Array.from({ length: MAX_WORKSPACES_PER_OWNER - 1 }, (_, i) => ({
            name: `Cliente ${i}`,
          })),
        )
        .returning({ workspaceId: workspace.id });
      const { userId } = person;
      await db
        .insert(membership)
        .values(rows.map(({ workspaceId }) => ({ workspaceId, userId, role: "owner" as const })));
    });
    expect((await call(person, "POST", MINE, { name: "El último" })).statusCode).toBe(201);
    const over = await call(person, "POST", MINE, { name: "Uno más" });
    expect(over.json()).toMatchObject({ error: "quota_exceeded" });
  });
});

describe("cambiar el nombre", () => {
  it("solo un dueño, y solo el suyo", async () => {
    const workspaceId = await createWorkspace(database.db, "Antes");
    const [owner, editor, stranger] = [await creator(), await creator(), await creator()];
    await join(owner, workspaceId, "owner");
    await join(editor, workspaceId, "editor");
    const url = `/v1/workspaces/${workspaceId}`;
    expect((await call(editor, "PATCH", url, { name: "Después" })).statusCode).toBe(403);
    expect((await call(stranger, "PATCH", url, { name: "Después" })).statusCode).toBe(404);
    expect((await call(owner, "PATCH", url, { name: "Después" })).statusCode).toBe(204);
    const rows = await database.asOwner((db) =>
      db.select({ name: workspace.name }).from(workspace).where(eq(workspace.id, workspaceId)),
    );
    expect(rows).toEqual([{ name: "Después" }]);
  });
});

describe("cómo va cada workspace", () => {
  it("solo los suyos, con sus proyectos y sus tareas", async () => {
    const person = await newPerson(database);
    const mine = await createWorkspace(database.db, "Mío");
    const other = await createWorkspace(database.db, "Ajeno");
    await join(person, mine, "viewer");
    await createProject(database.db, other, "web");
    const { id: projectId } = await createProject(database.db, mine, "web");
    const task = { workspaceId: mine, projectId, kind: "request" as const, detail: "", pieces: [] };
    await database.asOwner((db) =>
      db.insert(projectTask).values([
        { ...task, title: "Abierta", priority: "normal" },
        { ...task, title: "Hecha", priority: "high", state: "done" },
      ]),
    );
    expect(await summaryOf(person)).toEqual([
      { workspaceId: mine, projectCount: 1, urgentCount: 0, openTasks: 1 },
    ]);
    await database.asOwner((db) =>
      db
        .update(projectTask)
        .set({ priority: "high" })
        .where(and(eq(projectTask.projectId, projectId), eq(projectTask.title, "Abierta"))),
    );
    expect(await summaryOf(person)).toMatchObject([{ urgentCount: 1 }]);
  });

  it("cuenta una vez el proyecto con el análisis, el permiso o una comprobación mal", async () => {
    const person = await newPerson(database);
    const workspaceId = await createWorkspace(database.db, "Con fallos");
    await join(person, workspaceId, "owner");
    const ids = await Promise.all(
      ["a", "b", "c", "bien"].map(
        async (name) => (await createProject(database.db, workspaceId, name)).id,
      ),
    );
    const [a, b, c, fine] = ids as [string, string, string, string];
    const at = new Date().toISOString();
    const check = { id: 1, name: "ci", runId: 1, at };
    await database.asOwner(async (db) => {
      await db.insert(githubRepository).values(
        ids.map((projectId, i) => ({
          workspaceId,
          projectId,
          githubId: i + 1,
          installationId: 1,
          fullName: `sol/r${i}`,
          access: projectId === a ? ("removed" as const) : ("ok" as const),
        })),
      );
      await db.insert(repositoryChecks).values([
        { workspaceId, projectId: a, allowed: true, items: [{ ...check, state: "failed" }] },
        { workspaceId, projectId: b, allowed: true, items: [{ ...check, state: "failed" }] },
        { workspaceId, projectId: fine, allowed: true, items: [{ ...check, state: "ok" }] },
      ]);
      await db.insert(analysisJob).values({
        workspaceId,
        projectId: c,
        state: "failed",
        error: "internal",
        finishedAt: new Date(),
      });
    });
    expect(await summaryOf(person)).toEqual([
      { workspaceId, projectCount: 4, urgentCount: 3, openTasks: 0 },
    ]);
  });

  it("exige sesión", async () => {
    expect((await call(undefined, "GET", `${MINE}/summary`)).statusCode).toBe(401);
  });
});

it("la migración no da el permiso a quien llega después", async () => {
  const person = await newPerson(database);
  const rows = await database.asOwner((db) =>
    db
      .select({ allowed: appUser.canCreateWorkspaces })
      .from(appUser)
      .where(eq(appUser.id, person.userId)),
  );
  expect(rows).toEqual([{ allowed: false }]);
});
