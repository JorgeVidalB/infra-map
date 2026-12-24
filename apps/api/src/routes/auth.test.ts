import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { LoginError, type LoginProvider, type ProviderUser } from "../auth/provider.ts";
import { pkceChallenge, sha256Hex } from "../auth/secret.ts";
import { appUser, membership, type Role, userSession } from "../db/schema.ts";
import { signInUser } from "../db/users.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";

// Login y sesiones (ADR-053) con un proveedor simulado: el código es la clave de `accounts`.

const WEB = "https://web.example.com";
const SESSION = "__Host-im_session";
const LOGIN = "__Host-im_login";
const CONFIG = { logLevel: "silent", graphMaxBytes: 64 * 1024 } as const;
const RATE = { write: 100_000, read: 100_000 };

const accounts = new Map<string, ProviderUser | LoginError>();
let lastChallenge = "";

const provider: LoginProvider = {
  id: "workos",
  authorizationUrl: ({ state, codeChallenge }) => {
    lastChallenge = codeChallenge;
    return `https://login.example.com/?state=${state}`;
  },
  exchange: async ({ code, codeVerifier }) => {
    const found = accounts.get(code);
    if (found === undefined) throw new LoginError("rejected");
    if (found instanceof LoginError) throw found;
    // Como el proveedor real: el verificador tiene que ser el del reto.
    if (pkceChallenge(codeVerifier) !== lastChallenge) throw new LoginError("rejected");
    return found;
  },
  logoutUrl: (id) => `https://login.example.com/logout?id=${id}`,
};

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

function account(extra: Partial<ProviderUser> = {}): string {
  const code = randomUUID();
  accounts.set(code, {
    subject: `user_${code}`,
    email: "ana@example.com",
    name: "Ana",
    providerSessionId: "session_01",
    ...extra,
  });
  return code;
}

type Response = Awaited<ReturnType<typeof app.inject>>;

function cookieOf(response: Response, name: string) {
  return response.cookies.find((cookie) => cookie.name === name);
}

async function begin(query = "") {
  const response = await app.inject({ method: "GET", url: `/v1/auth/login${query}` });
  const state = new URL(String(response.headers.location)).searchParams.get("state") ?? "";
  return { response, state, cookies: { [LOGIN]: cookieOf(response, LOGIN)?.value ?? "" } };
}

async function finish(code: string, extraCookies: Record<string, string> = {}, query = "") {
  const { state, cookies } = await begin(query);
  return app.inject({
    method: "GET",
    url: "/v1/auth/callback",
    query: { code, state },
    cookies: { ...cookies, ...extraCookies },
  });
}

async function signIn(code = account()): Promise<string> {
  return cookieOf(await finish(code), SESSION)?.value ?? "";
}

function session(secret: string) {
  return app.inject({ method: "GET", url: "/v1/auth/session", cookies: { [SESSION]: secret } });
}

async function userIdOf(secret: string): Promise<string> {
  return ((await session(secret)).json() as { user: { id: string } }).user.id;
}

function post(url: string, secret: string, headers: Record<string, string> = { origin: WEB }) {
  return app.inject({ method: "POST", url, headers, cookies: { [SESSION]: secret } });
}

function create(workspaceId: string, secret: string, headers: Record<string, string>) {
  return app.inject({
    method: "POST",
    url: `/v1/workspaces/${workspaceId}/projects`,
    headers,
    cookies: { [SESSION]: secret },
    payload: { name: "Nova Store" },
  });
}

function list(workspaceId: string, secret: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "GET",
    url: `/v1/workspaces/${workspaceId}/projects`,
    headers,
    cookies: { [SESSION]: secret },
  });
}

async function addMember(secret: string, role: Role): Promise<string> {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const userId = await userIdOf(secret);
  await database.asOwner((owner) => owner.insert(membership).values({ workspaceId, userId, role }));
  return workspaceId;
}

function age(secret: string, values: Record<string, unknown>) {
  return database.asOwner((owner) =>
    owner
      .update(userSession)
      .set(values)
      .where(eq(userSession.sessionHash, sha256Hex(secret))),
  );
}

const daysAgo = (days: number) => sql`now() - make_interval(days => ${days})`;

beforeAll(async () => {
  database = await testDatabase();
  app = buildApp(CONFIG, database.db, { rateLimit: RATE, login: { provider, webOrigin: WEB } });
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe("entrar", () => {
  it("redirige al proveedor y guarda el intento en una cookie del navegador", async () => {
    const { response, state } = await begin();
    expect(response.statusCode).toBe(302);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookieOf(response, LOGIN)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 600,
    });
  });

  it("abre la sesión con una cookie que JavaScript no puede leer y vuelve a la web", async () => {
    const response = await finish(account());
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe(`${WEB}/`);
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    const cookie = cookieOf(response, SESSION);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    expect(cookie).not.toHaveProperty("domain");
    expect(cookieOf(response, LOGIN)?.value).toBe("");
    expect((await session(cookie!.value)).json()).toMatchObject({
      user: { email: "ana@example.com", name: "Ana" },
      workspaces: [],
    });
  });

  it("vuelve a la pantalla pedida, solo si es de la web", async () => {
    const path = `/w/${randomUUID()}/p/${randomUUID()}`;
    const response = await finish(account(), {}, `?volver=${path}`);
    expect(response.headers.location).toBe(WEB + path);
    const bad = ["https://evil.example", "//evil.example", "/\\evil.example", "/w/x"];
    const statuses = await Promise.all(
      bad.map(async (volver) => {
        const { statusCode } = await app.inject({
          method: "GET",
          url: "/v1/auth/login",
          query: { volver },
        });
        return statusCode;
      }),
    );
    expect(statuses).toStrictEqual([400, 400, 400, 400]);
  });

  it("rechaza una vuelta de otro navegador, con otro state o sin código", async () => {
    const code = account();
    const { state, cookies } = await begin();
    const url = "/v1/auth/callback";
    const responses = await Promise.all([
      app.inject({ method: "GET", url, query: { code, state } }),
      app.inject({ method: "GET", url, query: { code, state: "x".repeat(43) }, cookies }),
      app.inject({ method: "GET", url, query: { state }, cookies }),
      app.inject({ method: "GET", url: `${url}?code=a&code=b&state=${state}`, cookies }),
      app.inject({ method: "GET", url, query: { error: "access_denied", state }, cookies }),
      app.inject({ method: "GET", url, query: { code, state }, cookies: { [LOGIN]: "a.b.c" } }),
    ]);
    expect(responses.map((r) => r.headers.location)).toStrictEqual(
      responses.map(() => `${WEB}/?entrar=error`),
    );
    expect(responses.filter((r) => cookieOf(r, SESSION) !== undefined)).toStrictEqual([]);
  });

  it("si el proveedor rechaza el código o el correo no está verificado, no hay sesión", async () => {
    const rejected = await finish("desconocido");
    expect(rejected.headers.location).toBe(`${WEB}/?entrar=error`);
    accounts.set("sin-verificar", new LoginError("email_unverified"));
    const unverified = await finish("sin-verificar");
    expect(unverified.headers.location).toBe(`${WEB}/?entrar=correo-sin-verificar`);
    expect(cookieOf(unverified, SESSION)).toBeUndefined();
  });

  it("la misma cuenta es la misma persona, con sus datos al día", async () => {
    const subject = "user_repetida";
    const first = await signIn(account({ subject }));
    const again = await signIn(account({ subject, email: "nuevo@example.com", name: undefined }));
    expect(await userIdOf(again)).toBe(await userIdOf(first));
    expect((await session(first)).json()).toMatchObject({
      user: { email: "nuevo@example.com", name: null },
    });
  });

  it("dos cuentas con el mismo correo son dos personas", async () => {
    const [a, b] = [await signIn(), await signIn()];
    expect(await userIdOf(a)).not.toBe(await userIdOf(b));
  });

  it("dos primeros logins a la vez crean una sola persona", async () => {
    const user = { subject: "user_a_la_vez", email: "vez@example.com", name: undefined };
    const ids = await Promise.all(
      [1, 2, 3].map(() =>
        signInUser(database.db, "workos", { ...user, providerSessionId: undefined }),
      ),
    );
    expect(new Set(ids).size).toBe(1);
    const rows = await database.asOwner((owner) =>
      owner.select().from(appUser).where(eq(appUser.email, "vez@example.com")),
    );
    expect(rows.length).toBe(1);
  });

  it("volver a entrar invalida la sesión anterior del navegador", async () => {
    const old = await signIn();
    const response = await finish(account(), { [SESSION]: old });
    expect(cookieOf(response, SESSION)?.value).not.toBe(old);
    expect((await session(old)).statusCode).toBe(401);
  });
});

describe("sesión", () => {
  it("la base solo guarda el hash", async () => {
    const secret = await signIn();
    const rows = await database.asOwner((owner) => owner.select().from(userSession));
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(rows.map((row) => row.sessionHash)).toContain(sha256Hex(secret));
  });

  it("sin cookie, con una inventada o mal formada responde 401", async () => {
    const none = await app.inject({ method: "GET", url: "/v1/auth/session" });
    const statuses = [none, await session("a".repeat(43)), await session("x")].map(
      (response) => response.statusCode,
    );
    expect(statuses).toStrictEqual([401, 401, 401]);
  });

  it("caduca a los 7 días sin uso y a los 30 aunque se use", async () => {
    const [idle, old, alive] = [await signIn(), await signIn(), await signIn()];
    await age(idle, { lastUsedAt: daysAgo(7) });
    await age(old, { createdAt: daysAgo(30), expiresAt: daysAgo(0) });
    await age(alive, { lastUsedAt: daysAgo(6) });
    const statuses = [await session(idle), await session(old), await session(alive)].map(
      (response) => response.statusCode,
    );
    expect(statuses).toStrictEqual([401, 401, 200]);
    // El uso queda anotado: vuelven a contar los 7 días.
    const [row] = await database.asOwner((owner) =>
      owner
        .select({ recent: sql<boolean>`${userSession.lastUsedAt} > now() - interval '1 minute'` })
        .from(userSession)
        .where(eq(userSession.sessionHash, sha256Hex(alive))),
    );
    expect(row).toStrictEqual({ recent: true });
  });
});

describe("salir", () => {
  it("borra la sesión y manda a cerrar la del proveedor", async () => {
    const secret = await signIn();
    const response = await post("/v1/auth/logout", secret);
    expect(response.json()).toStrictEqual({
      redirectTo: "https://login.example.com/logout?id=session_01",
    });
    expect(cookieOf(response, SESSION)?.value).toBe("");
    expect((await session(secret)).statusCode).toBe(401);
  });

  it("cerrar todas borra las de esa persona, no las de otras", async () => {
    const subject = "user_dos_equipos";
    const [here, there, other] = [
      await signIn(account({ subject })),
      await signIn(account({ subject })),
      await signIn(),
    ];
    expect((await post("/v1/auth/logout-all", here)).statusCode).toBe(200);
    const statuses = [await session(here), await session(there), await session(other)].map(
      (response) => response.statusCode,
    );
    expect(statuses).toStrictEqual([401, 401, 200]);
  });

  it("exige el Origin de la web", async () => {
    const secret = await signIn();
    const headers: Record<string, string>[] = [
      {},
      { origin: "null" },
      { origin: "https://evil.example" },
      { origin: `${WEB}.evil.example` },
    ];
    const responses = await Promise.all(
      headers.map((value) => post("/v1/auth/logout", secret, value)),
    );
    expect(responses.map((response) => response.statusCode)).toStrictEqual([403, 403, 403, 403]);
    expect((await session(secret)).statusCode).toBe(200);
  });
});

describe("workspaces con sesión", () => {
  it.each([
    ["owner", 201],
    ["editor", 201],
    ["viewer", 403],
  ] as const)("%s lee; crear un proyecto da %i", async (role, status) => {
    const secret = await signIn();
    const workspaceId = await addMember(secret, role);
    expect((await list(workspaceId, secret)).statusCode).toBe(200);
    expect((await create(workspaceId, secret, { origin: WEB })).statusCode).toBe(status);
    expect((await session(secret)).json()).toMatchObject({
      workspaces: [{ id: workspaceId, name: "Equipo", role }],
    });
  });

  it("sin ser miembro, o con un id mal formado, responde 404", async () => {
    const workspaceId = await addMember(await signIn(), "owner");
    const stranger = await signIn();
    expect((await list(workspaceId, stranger)).statusCode).toBe(404);
    expect((await list("x", stranger)).statusCode).toBe(404);
  });

  it("un cambio sin el Origin de la web da 403", async () => {
    const secret = await signIn();
    const workspaceId = await addMember(secret, "owner");
    expect((await create(workspaceId, secret, {})).statusCode).toBe(403);
    const evil = await create(workspaceId, secret, { origin: "https://evil.example" });
    expect(evil.statusCode).toBe(403);
  });

  it("con Authorization, la cookie no cuenta", async () => {
    const secret = await signIn();
    const workspaceId = await addMember(secret, "owner");
    const bad = await list(workspaceId, secret, { authorization: "Bearer im_malo" });
    expect(bad.statusCode).toBe(401);
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read"],
      days: 1,
    });
    // El token es solo de lectura, aunque la cookie sea del dueño.
    const write = await create(workspaceId, secret, {
      origin: WEB,
      authorization: `Bearer ${token}`,
    });
    expect(write.statusCode).toBe(403);
  });
});

describe("sin login configurado", () => {
  it("no hay rutas de login y la cookie no cuenta", async () => {
    const secret = await signIn();
    const workspaceId = await addMember(secret, "owner");
    const plain = buildApp(CONFIG, database.db, { rateLimit: RATE });
    const cookies = { [SESSION]: secret };
    const login = await plain.inject({ method: "GET", url: "/v1/auth/login" });
    const projects = await plain.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects`,
      cookies,
    });
    await plain.close();
    expect([login.statusCode, projects.statusCode]).toStrictEqual([404, 401]);
  });
});

describe("registro", () => {
  it("nunca escribe el código, el state ni las cookies", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logged = buildApp({ ...CONFIG, logLevel: "trace" }, database.db, {
      rateLimit: RATE,
      login: { provider, webOrigin: WEB },
      logStream: stream,
    });
    await logged.inject({
      method: "GET",
      url: "/v1/auth/callback?code=codigo-secreto&state=estado-secreto",
      cookies: { [LOGIN]: "cookie-secreta" },
    });
    await logged.close();
    expect(lines.join("")).toContain("/v1/auth/callback");
    expect(lines.join("")).not.toContain("secret");
  });
});
