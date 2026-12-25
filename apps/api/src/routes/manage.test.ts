import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { sha256Hex } from "../auth/secret.ts";
import { addAnalysis } from "../db/analyses.ts";
import { createInvitation } from "../db/invitations.ts";
import { createProject } from "../db/projects.ts";
import {
  analysisRun,
  apiToken,
  appUser,
  githubRepository,
  invitation,
  membership,
  repository,
  type Role,
  userSession,
  workspace,
} from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { MAX_PENDING_INVITATIONS, MAX_TOKENS_PER_WORKSPACE } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Miembros, invitaciones y tokens (ADR-053, L4–L6). El login se prueba en auth.test.ts: aquí las
// sesiones se crean directamente.

const EXAMPLE = new URL(
  "../../../../packages/graph-schema/examples/nova-store.graph.json",
  import.meta.url,
);
const WEB = "https://web.example.com";
const SESSION = "__Host-im_session";
const INVITATION = "__Host-im_invitation";

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

async function join(workspaceId: string, role: Role): Promise<Person> {
  const person = await newPerson(database);
  await database.asOwner((owner) =>
    owner.insert(membership).values({ workspaceId, userId: person.userId, role }),
  );
  return person;
}

async function newTeam() {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  return { workspaceId, owner: await join(workspaceId, "owner") };
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function call(
  person: Person | undefined,
  method: Method,
  url: string,
  payload?: object,
  options: { headers?: Record<string, string>; cookies?: Record<string, string> } = {},
) {
  return app.inject({
    method,
    url: `/v1${url}`,
    headers: options.headers ?? { origin: WEB },
    cookies: { ...(person ? { [SESSION]: person.secret } : {}), ...options.cookies },
    ...(payload === undefined ? {} : { payload }),
  });
}

async function invite(owner: Person, workspaceId: string, email: string, role: Role = "editor") {
  const response = await call(owner, "POST", `/workspaces/${workspaceId}/invitations`, {
    email,
    role,
  });
  const body = response.json() as { url: string; invitation: { id: string } };
  return {
    response,
    id: body.invitation.id,
    secret: new URL(body.url).hash.slice(1),
    url: body.url,
  };
}

function accept(person: Person | undefined, secret: string) {
  return call(person, "POST", "/auth/invitation/accept", undefined, {
    cookies: { [INVITATION]: secret },
  });
}

async function roles(person: Person, workspaceId: string): Promise<Record<string, Role>> {
  const response = await call(person, "GET", `/workspaces/${workspaceId}/members`);
  const { items } = response.json() as { items: { userId: string; role: Role }[] };
  return Object.fromEntries(items.map((item) => [item.userId, item.role]));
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

describe("solo el dueño", () => {
  const ID = "00000000-0000-4000-8000-000000000000";
  const ROUTES: [Method, string, object?][] = [
    ["GET", "/members"],
    ["PATCH", `/members/${ID}`, { role: "owner" }],
    ["DELETE", `/members/${ID}`],
    ["GET", "/invitations"],
    ["POST", "/invitations", { email: "x@example.com", role: "owner" }],
    ["DELETE", `/invitations/${ID}`],
    ["GET", "/tokens"],
    ["POST", "/tokens", { name: "ci", scopes: ["read"] }],
    ["DELETE", `/tokens/${ID}`],
    ["DELETE", `/projects/${ID}`],
  ];

  it.each(ROUTES)("%s %s", async (method, path, payload) => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}${path}`;
    const editor = await join(workspaceId, "editor");
    const viewer = await join(workspaceId, "viewer");
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const statuses = [
      await call(editor, method, url, payload),
      await call(viewer, method, url, payload),
      await call(await newPerson(database), method, url, payload),
      await call(undefined, method, url, payload),
      // Un token no puede gestionar, ni aunque llegue con la cookie del dueño.
      await call(owner, method, url, payload, {
        headers: { origin: WEB, authorization: `Bearer ${token}` },
      }),
    ].map((response) => response.statusCode);
    expect(statuses).toStrictEqual([403, 403, 404, 401, 403]);
  });

  it("un cambio sin el Origin de la web da 403", async () => {
    const { workspaceId, owner } = await newTeam();
    const response = await call(
      owner,
      "POST",
      `/workspaces/${workspaceId}/tokens`,
      { name: "ci", scopes: ["read"] },
      { headers: { origin: "https://evil.example" } },
    );
    expect(response.statusCode).toBe(403);
  });
});

describe("miembros", () => {
  it("lista, cambia el rol y quita el acceso al momento", async () => {
    const { workspaceId, owner } = await newTeam();
    const other = await join(workspaceId, "viewer");
    const url = `/workspaces/${workspaceId}/members/${other.userId}`;
    expect((await call(owner, "PATCH", url, { role: "editor" })).statusCode).toBe(204);
    expect(await roles(owner, workspaceId)).toStrictEqual({
      [owner.userId]: "owner",
      [other.userId]: "editor",
    });
    expect((await call(owner, "DELETE", url)).statusCode).toBe(204);
    expect((await call(other, "GET", `/workspaces/${workspaceId}/projects`)).statusCode).toBe(404);
    expect((await call(owner, "DELETE", url)).statusCode).toBe(404);
  });

  it("el único dueño no se puede quitar ni bajar de rol", async () => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}/members/${owner.userId}`;
    const responses = [
      await call(owner, "DELETE", url),
      await call(owner, "PATCH", url, { role: "viewer" }),
    ];
    expect(responses.map((r) => [r.statusCode, r.json()])).toStrictEqual([
      [409, { error: "last_owner" }],
      [409, { error: "last_owner" }],
    ]);
    expect((await call(owner, "PATCH", url, { role: "owner" })).statusCode).toBe(204);
  });

  it("dos dueños que se quitan a la vez dejan a uno", async () => {
    const { workspaceId, owner } = await newTeam();
    const second = await join(workspaceId, "owner");
    const url = `/workspaces/${workspaceId}/members`;
    await Promise.all([
      call(owner, "DELETE", `${url}/${second.userId}`),
      call(second, "DELETE", `${url}/${owner.userId}`),
    ]);
    const left = await database.asOwner((db) =>
      db.select().from(membership).where(eq(membership.workspaceId, workspaceId)),
    );
    expect(left.map((row) => row.role)).toStrictEqual(["owner"]);
  });

  it("un dueño no toca a los miembros de otro workspace", async () => {
    const a = await newTeam();
    const b = await newTeam();
    const url = `/workspaces/${a.workspaceId}/members/${b.owner.userId}`;
    expect((await call(a.owner, "DELETE", url)).statusCode).toBe(404);
    expect(await roles(b.owner, b.workspaceId)).toStrictEqual({ [b.owner.userId]: "owner" });
  });

  it("rechaza un rol desconocido", async () => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}/members/${owner.userId}`;
    expect((await call(owner, "PATCH", url, { role: "admin" })).statusCode).toBe(400);
  });
});

describe("invitaciones", () => {
  it("el enlace lleva el secreto tras # y la base solo guarda su hash", async () => {
    const { workspaceId, owner } = await newTeam();
    const { response, secret, url } = await invite(owner, workspaceId, "Nueva@Example.com");
    expect(response.statusCode).toBe(201);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(url).toBe(`${WEB}/invitacion#${secret}`);
    const list = await call(owner, "GET", `/workspaces/${workspaceId}/invitations`);
    expect(list.json()).toMatchObject({ items: [{ email: "nueva@example.com", role: "editor" }] });
    expect(list.body).not.toContain(secret);
    const rows = await database.asOwner((db) =>
      db.select().from(invitation).where(eq(invitation.workspaceId, workspaceId)),
    );
    expect(rows).toMatchObject([{ tokenHash: sha256Hex(secret), invitedBy: owner.userId }]);
  });

  it("la persona invitada la ve, la acepta una vez y entra con su rol", async () => {
    const { workspaceId, owner } = await newTeam();
    const guest = await newPerson(database);
    const { secret } = await invite(owner, workspaceId, guest.email.toUpperCase());
    // Antes de entrar, la web deja el secreto en una cookie que no puede leer.
    const saved = await call(undefined, "PUT", "/auth/invitation", { secret });
    const cookie = saved.cookies.find((item) => item.name === INVITATION);
    expect(saved.statusCode).toBe(204);
    expect(cookie).toMatchObject({
      value: secret,
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
    });
    const seen = await call(undefined, "GET", "/auth/invitation", undefined, {
      cookies: { [INVITATION]: secret },
    });
    expect(seen.json()).toStrictEqual({
      email: guest.email,
      workspace: { name: "Equipo" },
      role: "editor",
    });
    const accepted = await accept(guest, secret);
    expect(accepted.json()).toStrictEqual({ workspaceId });
    expect(accepted.cookies.find((item) => item.name === INVITATION)?.value).toBe("");
    expect((await roles(owner, workspaceId))[guest.userId]).toBe("editor");
    expect((await accept(guest, secret)).statusCode).toBe(404);
  });

  it("el correo es una etiqueta: la acepta quien tiene el enlace", async () => {
    const { workspaceId, owner } = await newTeam();
    const guest = await newPerson(database);
    const { secret } = await invite(owner, workspaceId, "otra@example.com");
    expect((await accept(guest, secret)).statusCode).toBe(200);
    expect((await roles(owner, workspaceId))[guest.userId]).toBe("editor");
  });

  it("no sirve sin sesión ni desde otro sitio", async () => {
    const { workspaceId, owner } = await newTeam();
    const guest = await newPerson(database);
    const { secret } = await invite(owner, workspaceId, guest.email, "owner");
    expect((await accept(undefined, secret)).statusCode).toBe(401);
    const forged = await call(guest, "POST", "/auth/invitation/accept", undefined, {
      headers: { origin: "https://evil.example" },
      cookies: { [INVITATION]: secret },
    });
    expect(forged.statusCode).toBe(403);
    expect(Object.keys(await roles(owner, workspaceId))).toStrictEqual([owner.userId]);
  });

  it("no sirve caducada, anulada, sustituida ni inventada", async () => {
    const { workspaceId, owner } = await newTeam();
    const guest = await newPerson(database);
    const first = await invite(owner, workspaceId, guest.email);
    const second = await invite(owner, workspaceId, guest.email);
    expect((await accept(guest, first.secret)).statusCode).toBe(404);
    const url = `/workspaces/${workspaceId}/invitations/${second.id}`;
    expect((await call(owner, "DELETE", url)).statusCode).toBe(204);
    expect((await accept(guest, second.secret)).statusCode).toBe(404);
    const third = await invite(owner, workspaceId, guest.email);
    await database.asOwner((db) =>
      db
        .update(invitation)
        .set({ createdAt: sql`now() - interval '8 days'`, expiresAt: sql`now()` })
        .where(eq(invitation.id, third.id)),
    );
    expect((await accept(guest, third.secret)).statusCode).toBe(404);
    expect((await accept(guest, "a".repeat(43))).statusCode).toBe(404);
  });

  it("aceptada dos veces a la vez, solo cuenta una", async () => {
    const { workspaceId, owner } = await newTeam();
    const guest = await newPerson(database);
    const { secret } = await invite(owner, workspaceId, guest.email);
    const statuses = await Promise.all([accept(guest, secret), accept(guest, secret)]);
    expect(statuses.filter((response) => response.statusCode === 200).length).toBe(1);
  });

  it("quien ya es miembro conserva su rol y no gasta la invitación", async () => {
    const { workspaceId, owner } = await newTeam();
    const { id, secret } = await invite(owner, workspaceId, owner.email, "viewer");
    const response = await accept(owner, secret);
    expect([response.statusCode, response.json()]).toStrictEqual([
      409,
      { error: "already_exists" },
    ]);
    expect(await roles(owner, workspaceId)).toStrictEqual({ [owner.userId]: "owner" });
    const [row] = await database.asOwner((db) =>
      db.select().from(invitation).where(eq(invitation.id, id)),
    );
    expect(row?.acceptedAt).toBeNull();
  });

  it("no anula una invitación de otro workspace", async () => {
    const a = await newTeam();
    const b = await newTeam();
    const { id } = await invite(b.owner, b.workspaceId, "x@example.com");
    const url = `/workspaces/${a.workspaceId}/invitations/${id}`;
    expect((await call(a.owner, "DELETE", url)).statusCode).toBe(404);
  });

  it("rechaza correos mal formados y aplica la cuota", async () => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}/invitations`;
    const bad = ["x", "a b@example.com", "a@b", "a@@example.com", "ñ@example.com"];
    const responses = await Promise.all(
      bad.map((email) => call(owner, "POST", url, { email, role: "viewer" })),
    );
    expect(responses.map((response) => response.statusCode)).toStrictEqual(bad.map(() => 400));
    await Promise.all(
      Array.from({ length: MAX_PENDING_INVITATIONS }, (_, i) =>
        createInvitation(database.db, { workspaceId, email: `p${i}@example.com`, role: "viewer" }),
      ),
    );
    const over = await call(owner, "POST", url, { email: "otra@example.com", role: "viewer" });
    expect(over.json()).toStrictEqual({ error: "quota_exceeded" });
  });
});

async function newProject(workspaceId: string, name: string) {
  const { id } = await createProject(database.db, workspaceId, name);
  const graph = ingestGraph(readFileSync(EXAMPLE, "utf8"), 1024 * 1024);
  if (!graph.ok) throw new Error("el ejemplo no es válido");
  await addAnalysis(database.db, workspaceId, id, graph.graph);
  await database.asOwner((owner) =>
    owner.insert(githubRepository).values({
      workspaceId,
      projectId: id,
      githubId: 7,
      installationId: 1,
      fullName: "nova/web",
    }),
  );
  return id;
}

// El ejemplo sale de tres repositorios.
const SAVED = [1, 3, 1];
const rowsOf = (projectId: string) =>
  database.asOwner(async (owner) => [
    await owner.$count(analysisRun, eq(analysisRun.projectId, projectId)),
    await owner.$count(repository, eq(repository.projectId, projectId)),
    await owner.$count(githubRepository, eq(githubRepository.projectId, projectId)),
  ]);

describe("borrar un proyecto", () => {
  it("se lleva sus análisis y su conexión, y el repositorio se puede conectar otra vez", async () => {
    const { workspaceId, owner } = await newTeam();
    const projects = `/workspaces/${workspaceId}/projects`;
    const id = await newProject(workspaceId, "web");
    const kept = await createProject(database.db, workspaceId, "api");
    expect(await rowsOf(id)).toStrictEqual(SAVED);
    expect((await call(owner, "DELETE", `${projects}/${id}`)).statusCode).toBe(204);
    expect(await rowsOf(id)).toStrictEqual([0, 0, 0]);
    expect((await call(owner, "GET", projects)).json()).toStrictEqual({ items: [kept] });
    expect((await call(owner, "DELETE", `${projects}/${id}`)).statusCode).toBe(404);
    // Ni el nombre ni el repositorio quedan ocupados.
    expect(await rowsOf(await newProject(workspaceId, "web"))).toStrictEqual(SAVED);
  });

  it("no borra el de otro workspace", async () => {
    const { workspaceId, owner } = await newTeam();
    const other = await newTeam();
    const id = await newProject(other.workspaceId, "web");
    const response = await call(owner, "DELETE", `/workspaces/${workspaceId}/projects/${id}`);
    expect(response.statusCode).toBe(404);
    expect(await rowsOf(id)).toStrictEqual(SAVED);
  });
});

describe("tokens", () => {
  it("se crea, sirve, se lista sin su valor y se revoca", async () => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}/tokens`;
    const created = await call(owner, "POST", url, { name: "ci", scopes: ["read"], days: 30 });
    expect(created.statusCode).toBe(201);
    const { id, token } = created.json() as { id: string; token: string };
    const read = () =>
      app.inject({
        method: "GET",
        url: `/v1/workspaces/${workspaceId}/projects`,
        headers: { authorization: `Bearer ${token}` },
      });
    expect((await read()).statusCode).toBe(200);
    const list = await call(owner, "GET", url);
    expect(list.json()).toMatchObject({ items: [{ id, name: "ci", scopes: ["read"] }] });
    expect(list.body).not.toContain(token);
    expect((await call(owner, "DELETE", `${url}/${id}`)).statusCode).toBe(204);
    expect((await read()).statusCode).toBe(401);
    expect((await call(owner, "GET", url)).json()).toStrictEqual({ items: [] });
    expect((await call(owner, "DELETE", `${url}/${id}`)).statusCode).toBe(404);
  });

  it("valida la petición y aplica la cuota", async () => {
    const { workspaceId, owner } = await newTeam();
    const url = `/workspaces/${workspaceId}/tokens`;
    const bad = [
      { name: "ci", scopes: [] },
      { name: "ci", scopes: ["manage"] },
      { name: "", scopes: ["read"] },
      { name: "ci", scopes: ["read"], days: 366 },
    ];
    const responses = await Promise.all(bad.map((body) => call(owner, "POST", url, body)));
    expect(responses.map((response) => response.statusCode)).toStrictEqual([400, 400, 400, 400]);
    await database.asOwner((db) =>
      db.insert(apiToken).values(
        Array.from({ length: MAX_TOKENS_PER_WORKSPACE }, () => ({
          workspaceId,
          name: "lleno",
          tokenHash: sha256Hex(randomUUID()),
          scopes: ["read" as const],
          expiresAt: new Date(Date.now() + 86_400_000),
        })),
      ),
    );
    const over = await call(owner, "POST", url, { name: "ci", scopes: ["read"] });
    expect(over.json()).toStrictEqual({ error: "quota_exceeded" });
  });
});

/** Como si hubiera entrado hace rato. */
const age = (person: Person) =>
  database.asOwner((owner) =>
    owner
      .update(userSession)
      .set({ createdAt: sql`now() - interval '10 minutes'` })
      .where(eq(userSession.userId, person.userId)),
  );

const exists = (person: Person) =>
  database.asOwner(
    async (owner) => (await owner.$count(appUser, eq(appUser.id, person.userId))) > 0,
  );

describe("borrar el workspace", () => {
  it("un dueño lo borra con todo, y sus personas siguen teniendo cuenta", async () => {
    const { workspaceId, owner } = await newTeam();
    const other = await newTeam();
    const viewer = await join(workspaceId, "viewer");
    const id = await newProject(workspaceId, "web");
    await invite(owner, workspaceId, "eva@example.com");
    expect((await call(owner, "DELETE", `/workspaces/${workspaceId}`)).statusCode).toBe(204);
    expect(await rowsOf(id)).toStrictEqual([0, 0, 0]);
    const left = await database.asOwner(async (db) => [
      await db.$count(workspace, eq(workspace.id, workspaceId)),
      await db.$count(membership, eq(membership.workspaceId, workspaceId)),
      await db.$count(invitation, eq(invitation.workspaceId, workspaceId)),
      await db.$count(workspace, eq(workspace.id, other.workspaceId)),
    ]);
    expect(left).toStrictEqual([0, 0, 0, 1]);
    expect(await exists(viewer)).toBe(true);
    expect((await call(owner, "GET", "/auth/session")).json()).toMatchObject({ workspaces: [] });
  });

  it("solo un dueño que entró hace poco, y desde la web", async () => {
    const { workspaceId, owner } = await newTeam();
    const editor = await join(workspaceId, "editor");
    const outsider = (await newTeam()).owner;
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const url = `/workspaces/${workspaceId}`;
    expect((await call(editor, "DELETE", url)).statusCode).toBe(403);
    expect((await call(outsider, "DELETE", url)).statusCode).toBe(404);
    expect((await call(owner, "DELETE", url, undefined, { headers: {} })).statusCode).toBe(403);
    const headers = { authorization: `Bearer ${token}` };
    expect((await call(undefined, "DELETE", url, undefined, { headers })).statusCode).toBe(403);
    await age(owner);
    expect((await call(owner, "DELETE", url)).json()).toStrictEqual({
      error: "recent_login_required",
    });
    expect(Object.keys(await roles(owner, workspaceId))).toHaveLength(2);
  });
});

describe("borrar la cuenta", () => {
  it("sale de sus workspaces, que se quedan, y no deja su correo", async () => {
    const { workspaceId, owner } = await newTeam();
    const second = await newTeam();
    const person = await join(workspaceId, "owner");
    await database.asOwner((db) =>
      db
        .insert(membership)
        .values({ workspaceId: second.workspaceId, userId: person.userId, role: "viewer" }),
    );
    await invite(owner, workspaceId, person.email);
    const response = await call(person, "DELETE", "/auth/account");
    expect(response.statusCode).toBe(204);
    expect(response.cookies.find((cookie) => cookie.name === SESSION)?.value).toBe("");
    expect(await exists(person)).toBe(false);
    expect((await call(person, "GET", "/auth/session")).statusCode).toBe(401);
    expect(await roles(owner, workspaceId)).toStrictEqual({ [owner.userId]: "owner" });
    expect(await roles(second.owner, second.workspaceId)).toStrictEqual({
      [second.owner.userId]: "owner",
    });
    const invited = await database.asOwner((db) =>
      db.$count(invitation, eq(invitation.email, person.email)),
    );
    expect(invited).toBe(0);
  });

  it("el único dueño no puede, y no sale de ningún sitio a medias", async () => {
    const { workspaceId, owner } = await newTeam();
    const others = [await newTeam(), await newTeam()];
    await database.asOwner((db) =>
      db.insert(membership).values(
        others.map((team) => ({
          workspaceId: team.workspaceId,
          userId: owner.userId,
          role: "viewer" as const,
        })),
      ),
    );
    const response = await call(owner, "DELETE", "/auth/account");
    expect([response.statusCode, response.json()]).toStrictEqual([409, { error: "last_owner" }]);
    const { workspaces } = (await call(owner, "GET", "/auth/session")).json() as {
      workspaces: unknown[];
    };
    expect(workspaces).toHaveLength(3);
    expect((await call(owner, "DELETE", `/workspaces/${workspaceId}`)).statusCode).toBe(204);
    expect((await call(owner, "DELETE", "/auth/account")).statusCode).toBe(204);
  });

  it("dos dueños que se dan de baja a la vez dejan a uno", async () => {
    const { workspaceId, owner } = await newTeam();
    const second = await join(workspaceId, "owner");
    const codes = await Promise.all(
      [owner, second].map(
        async (person) => (await call(person, "DELETE", "/auth/account")).statusCode,
      ),
    );
    expect(codes.toSorted((a, b) => a - b)).toStrictEqual([204, 409]);
  });

  it("exige haber entrado hace poco y el Origin de la web", async () => {
    const person = await newPerson(database);
    expect(
      (await call(person, "DELETE", "/auth/account", undefined, { headers: {} })).statusCode,
    ).toBe(403);
    await age(person);
    expect((await call(person, "DELETE", "/auth/account")).json()).toStrictEqual({
      error: "recent_login_required",
    });
    expect(await exists(person)).toBe(true);
  });
});
