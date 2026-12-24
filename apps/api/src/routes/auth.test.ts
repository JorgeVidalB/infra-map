import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.ts";
import { sha256Hex } from "../auth/secret.ts";
import { createInvitation } from "../db/invitations.ts";
import {
  appUser,
  invitation,
  membership,
  passkey,
  passkeyChallenge,
  recoveryCode,
  type Role,
  userSession,
} from "../db/schema.ts";
import { issueCode, membersByEmail } from "../db/recovery.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { MAX_PASSKEYS_PER_USER } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { Authenticator, type Tamper } from "../test/authenticator.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson } from "../test/people.ts";

// Alta, entrada, llaves, recuperación y sesiones (ADR-053 y ADR-054) con un dispositivo simulado.

const WEB = "https://web.example.com";
const SESSION = "__Host-im_session";
const CHALLENGE = "__Host-im_challenge";
const INVITATION = "__Host-im_invitation";
const CONFIG = { logLevel: "silent", graphMaxBytes: 64 * 1024 } as const;
const RATE = { write: 100_000, read: 100_000 };
const CODE = /^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){3}$/;

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

type Response = Awaited<ReturnType<typeof app.inject>>;
type Cookies = Record<string, string>;

function cookieOf(response: Response, name: string) {
  return response.cookies.find((cookie) => cookie.name === name);
}

function send(
  method: "POST" | "DELETE",
  path: string,
  request: { payload?: object; cookies?: Cookies; headers?: Record<string, string> } = {},
) {
  return app.inject({
    method,
    url: `/v1/auth${path}`,
    headers: request.headers ?? { origin: WEB },
    cookies: request.cookies ?? {},
    ...(request.payload === undefined ? {} : { payload: request.payload }),
  });
}

/** Pide opciones y devuelve también la cookie del reto. */
async function options(path: string, cookies: Cookies = {}) {
  const response = await send("POST", `${path}/options`, { cookies });
  const challenge = cookieOf(response, CHALLENGE)?.value ?? "";
  return {
    response,
    body: response.json() as { challenge: string; user: { id: string } },
    cookies: { ...cookies, [CHALLENGE]: challenge },
  };
}

async function invite(role: Role = "owner", email = "ana@example.com") {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const { secret } = await createInvitation(database.db, { workspaceId, email, role });
  return { workspaceId, cookies: { [INVITATION]: secret } };
}

interface Member {
  readonly device: Authenticator;
  readonly secret: string;
  readonly workspaceId: string;
  readonly codes: string[];
}

async function signUp(email?: string): Promise<Member> {
  const { workspaceId, cookies } = await invite("owner", email);
  const device = new Authenticator(WEB);
  const start = await options("/signup", cookies);
  const response = await send("POST", "/signup", {
    cookies: start.cookies,
    payload: { name: "Ana", keyName: "Portátil", credential: device.create(start.body) },
  });
  const { recoveryCodes } = response.json() as { recoveryCodes: string[] };
  const secret = cookieOf(response, SESSION)?.value ?? "";
  return { device, secret, workspaceId, codes: recoveryCodes };
}

async function login(device: Authenticator, tamper: Tamper = {}, extra: Cookies = {}) {
  const start = await options("/login", extra);
  return send("POST", "/login", {
    cookies: start.cookies,
    payload: { credential: device.get(start.body, tamper) },
  });
}

async function addKey(secret: string, device: Authenticator, tamper: Tamper = {}) {
  const start = await options("/passkeys", { [SESSION]: secret });
  if (start.response.statusCode !== 200) return start.response;
  return send("POST", "/passkeys", {
    cookies: start.cookies,
    payload: { keyName: "Móvil", credential: device.create(start.body, tamper) },
  });
}

async function keysOf(secret: string) {
  const cookies = { [SESSION]: secret };
  const response = await app.inject({ method: "GET", url: "/v1/auth/passkeys", cookies });
  return response.json() as {
    items: { id: string; name: string; lastUsedAt: string | null }[];
    recoveryCodesLeft: number;
  };
}

function session(secret: string) {
  return app.inject({ method: "GET", url: "/v1/auth/session", cookies: { [SESSION]: secret } });
}

async function signIn(): Promise<string> {
  return (await newPerson(database, "ana@example.com")).secret;
}

async function userIdOf(secret: string): Promise<string> {
  return ((await session(secret)).json() as { user: { id: string } }).user.id;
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

async function joinAs(secret: string, role: Role): Promise<string> {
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

const statusOf = (response: Response) => response.statusCode;

beforeAll(async () => {
  database = await testDatabase();
  app = buildApp(CONFIG, database.db, { rateLimit: RATE, login: { webOrigin: WEB } });
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe("alta con invitación", () => {
  it("pide una llave que sirva para entrar sin escribir nada y con huella, cara o PIN", async () => {
    const { cookies } = await invite();
    const { response } = await options("/signup", cookies);
    expect(response.json()).toMatchObject({
      rp: { id: "web.example.com", name: "Infra Map" },
      user: { name: "ana@example.com" },
      attestation: "none",
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    expect(cookieOf(response, CHALLENGE)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      maxAge: 300,
    });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("crea la cuenta, da acceso, abre la sesión y muestra diez códigos una vez", async () => {
    const { secret, workspaceId, codes } = await signUp();
    expect(codes.filter((code) => CODE.test(code)).length).toBe(10);
    expect(new Set(codes).size).toBe(10);
    expect((await session(secret)).json()).toMatchObject({
      user: { email: "ana@example.com", name: "Ana" },
      workspaces: [{ id: workspaceId, name: "Equipo", role: "owner" }],
    });
    expect(await keysOf(secret)).toMatchObject({
      items: [{ name: "Portátil", backedUp: true, lastUsedAt: null }],
      recoveryCodesLeft: 10,
    });
    const rows = await database.asOwner((owner) => owner.select().from(recoveryCode));
    expect(JSON.stringify(rows)).not.toContain(codes[0]);
    expect(JSON.stringify(rows)).not.toContain(codes[0]!.replaceAll("-", ""));
  });

  it("la cookie de sesión no la puede leer JavaScript ni otro subdominio", async () => {
    const { device } = await signUp();
    const cookie = cookieOf(await login(device), SESSION);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
    expect(cookie).not.toHaveProperty("domain");
  });

  it("sin invitación, o con una que no vale, no empieza", async () => {
    const none = await options("/signup");
    const fake = await options("/signup", { [INVITATION]: "a".repeat(43) });
    expect([none.response, fake.response].map(statusOf)).toStrictEqual([404, 404]);
  });

  it("una invitación anulada a mitad del alta no deja cuenta ni llave", async () => {
    const { workspaceId, cookies } = await invite("owner", "a-medias@example.com");
    const device = new Authenticator(WEB);
    const start = await options("/signup", cookies);
    await database.asOwner((owner) =>
      owner.delete(invitation).where(eq(invitation.workspaceId, workspaceId)),
    );
    const response = await send("POST", "/signup", {
      cookies: start.cookies,
      payload: { keyName: "x", credential: device.create(start.body) },
    });
    expect(response.statusCode).toBe(404);
    const people = await database.asOwner((owner) =>
      owner.select().from(appUser).where(eq(appUser.email, "a-medias@example.com")),
    );
    expect(people).toStrictEqual([]);
    expect((await login(device)).statusCode).toBe(401);
  });

  it("dos altas a la vez con el mismo enlace dejan una sola cuenta", async () => {
    const { workspaceId, cookies } = await invite();
    const attempts = await Promise.all(
      [1, 2].map(async () => {
        const start = await options("/signup", cookies);
        const credential = new Authenticator(WEB).create(start.body);
        return send("POST", "/signup", {
          cookies: start.cookies,
          payload: { keyName: "x", credential },
        });
      }),
    );
    expect(attempts.map(statusOf).toSorted()).toStrictEqual([201, 404]);
    const members = await database.asOwner((owner) =>
      owner.select().from(membership).where(eq(membership.workspaceId, workspaceId)),
    );
    expect(members.length).toBe(1);
  });

  it.each<[string, Tamper]>([
    ["de otra web", { origin: "https://evil.example" }],
    ["de otro dominio", { rpId: "evil.example" }],
    ["sin huella, cara ni PIN", { unverified: true }],
  ])("rechaza una llave %s", async (_name, tamper) => {
    const { cookies } = await invite();
    const start = await options("/signup", cookies);
    const credential = new Authenticator(WEB).create(start.body, tamper);
    const response = await send("POST", "/signup", {
      cookies: start.cookies,
      payload: { keyName: "x", credential },
    });
    expect([response.statusCode, response.json()]).toStrictEqual([401, { error: "unauthorized" }]);
  });

  it("rechaza una llave con certificado sin abrir ninguna dirección", async () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    const { cookies } = await invite();
    const start = await options("/signup", cookies);
    const certificate = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x00]);
    const credential = new Authenticator(WEB).create(start.body, { certificate });
    const response = await send("POST", "/signup", {
      cookies: start.cookies,
      payload: { keyName: "x", credential },
    });
    expect(response.statusCode).toBe(401);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });
});

describe("entrar", () => {
  it("entra con la llave sin decir quién es", async () => {
    const { device, secret } = await signUp();
    const start = await options("/login");
    expect(start.response.json()).toMatchObject({
      rpId: "web.example.com",
      userVerification: "required",
    });
    const response = await login(device);
    expect(response.statusCode).toBe(204);
    const again = cookieOf(response, SESSION)?.value ?? "";
    expect(await userIdOf(again)).toBe(await userIdOf(secret));
    expect((await keysOf(again)).items[0]?.lastUsedAt).toMatch(/^20/);
  });

  it.each<[string, Tamper]>([
    ["otra web", { origin: "https://evil.example" }],
    ["otro dominio", { rpId: "evil.example" }],
    ["una llave sin desbloquear", { unverified: true }],
  ])("rechaza %s", async (_name, tamper) => {
    const { device } = await signUp();
    const response = await login(device, tamper);
    expect(response.statusCode).toBe(401);
    expect(cookieOf(response, SESSION)).toBeUndefined();
  });

  it("rechaza una llave desconocida y la firma de otra llave", async () => {
    const { device } = await signUp();
    const stranger = new Authenticator(WEB);
    // Creada para otra cuenta que aquí no existe.
    stranger.create({ challenge: "x", user: { id: "b3RyYQ" } });
    const start = await options("/login");
    const forged = { ...stranger.get(start.body), id: device.credentialId };
    const swapped = await send("POST", "/login", {
      cookies: start.cookies,
      payload: { credential: { ...forged, rawId: device.credentialId } },
    });
    expect([await login(stranger), swapped].map(statusOf)).toStrictEqual([401, 401]);
  });

  it("una respuesta copiada no sirve otra vez, ni en otro navegador", async () => {
    const { device } = await signUp();
    const start = await options("/login");
    const payload = { credential: device.get(start.body) };
    const other = await options("/login");
    const elsewhere = await send("POST", "/login", { cookies: other.cookies, payload });
    const first = await send("POST", "/login", { cookies: start.cookies, payload });
    const replay = await send("POST", "/login", { cookies: start.cookies, payload });
    const bare = await send("POST", "/login", { payload });
    expect([elsewhere, first, replay, bare].map(statusOf)).toStrictEqual([401, 204, 401, 401]);
  });

  it("el reto caduca, no vale para otra cosa y se limpia", async () => {
    const { device } = await signUp();
    const late = await options("/login");
    await database.asOwner((owner) =>
      owner.update(passkeyChallenge).set({ expiresAt: sql`now()` }),
    );
    const expired = await send("POST", "/login", {
      cookies: late.cookies,
      payload: { credential: device.get(late.body) },
    });
    const signup = await options("/signup", (await invite()).cookies);
    const crossed = await send("POST", "/login", {
      cookies: signup.cookies,
      payload: { credential: device.get(signup.body) },
    });
    expect([expired, crossed].map(statusOf)).toStrictEqual([401, 401]);
    const hash = sha256Hex(late.body.challenge);
    const left = await database.asOwner((owner) =>
      owner.select().from(passkeyChallenge).where(eq(passkeyChallenge.challengeHash, hash)),
    );
    expect(left).toStrictEqual([]);
  });

  it("un contador que retrocede delata una llave copiada", async () => {
    const { device } = await signUp();
    const statuses = [
      await login(device, { counter: 9 }),
      await login(device, { counter: 9 }),
      await login(device, { counter: 10 }),
    ].map(statusOf);
    expect(statuses).toStrictEqual([204, 401, 204]);
  });

  it("volver a entrar cierra la sesión anterior del navegador", async () => {
    const { device, secret } = await signUp();
    expect((await login(device, {}, { [SESSION]: secret })).statusCode).toBe(204);
    expect((await session(secret)).statusCode).toBe(401);
  });

  it("rechaza respuestas mal formadas sin citar nada", async () => {
    const start = await options("/login");
    const bodies = [{}, { credential: {} }, { credential: { id: "<script>" } }];
    const responses = await Promise.all(
      bodies.map((payload) => send("POST", "/login", { cookies: start.cookies, payload })),
    );
    expect(responses.map((response) => response.json())).toStrictEqual(
      bodies.map(() => ({ error: "bad_request" })),
    );
  });
});

describe("llaves", () => {
  it("se añade otra, se entra con ella y se borra la primera", async () => {
    const { device, secret } = await signUp();
    const phone = new Authenticator(WEB);
    expect((await addKey(secret, phone)).statusCode).toBe(204);
    const other = cookieOf(await login(phone), SESSION)?.value ?? "";
    const { items } = await keysOf(secret);
    expect(items.map((item) => item.name)).toStrictEqual(["Portátil", "Móvil"]);
    const cookies = { [SESSION]: other };
    expect((await send("DELETE", `/passkeys/${items[0]!.id}`, { cookies })).statusCode).toBe(204);
    expect((await login(device)).statusCode).toBe(401);
    // Quien tuviera la sesión del dispositivo borrado también sale.
    const statuses = [await session(secret), await session(other)].map(statusOf);
    expect(statuses).toStrictEqual([401, 200]);
  });

  it("la única llave no se borra, ni con dos borrados a la vez", async () => {
    const { secret } = await signUp();
    const cookies = { [SESSION]: secret };
    const [only] = (await keysOf(secret)).items;
    const alone = await send("DELETE", `/passkeys/${only!.id}`, { cookies });
    expect([alone.statusCode, alone.json()]).toStrictEqual([409, { error: "last_passkey" }]);
    await addKey(secret, new Authenticator(WEB));
    const { items } = await keysOf(secret);
    await Promise.all(items.map((item) => send("DELETE", `/passkeys/${item.id}`, { cookies })));
    expect((await keysOf(secret)).items.length).toBe(1);
  });

  it("no toca las llaves de otra persona", async () => {
    const [ana, bea] = [await signUp(), await signUp()];
    await addKey(bea.secret, new Authenticator(WEB));
    const [target] = (await keysOf(bea.secret)).items;
    const cookies = { [SESSION]: ana.secret };
    expect((await send("DELETE", `/passkeys/${target!.id}`, { cookies })).statusCode).toBe(404);
    expect((await keysOf(bea.secret)).items.length).toBe(2);
  });

  it("una llave es de una sola persona, y el reto también", async () => {
    const [ana, bea] = [await signUp(), await signUp()];
    const repeated = await addKey(bea.secret, ana.device);
    expect([repeated.statusCode, repeated.json()]).toStrictEqual([
      409,
      { error: "already_exists" },
    ]);
    const start = await options("/passkeys", { [SESSION]: ana.secret });
    const stolen = await send("POST", "/passkeys", {
      cookies: { ...start.cookies, [SESSION]: bea.secret },
      payload: { keyName: "x", credential: new Authenticator(WEB).create(start.body) },
    });
    expect(stolen.statusCode).toBe(401);
  });

  it("aplica el máximo por persona", async () => {
    const { secret } = await signUp();
    const userId = await userIdOf(secret);
    await database.asOwner((owner) =>
      owner.insert(passkey).values(
        Array.from({ length: MAX_PASSKEYS_PER_USER - 1 }, () => ({
          userId,
          name: "Llave",
          credentialId: randomUUID(),
          publicKey: "clave",
          counter: 0,
          transports: [],
          backedUp: false,
        })),
      ),
    );
    const over = await addKey(secret, new Authenticator(WEB));
    expect(over.json()).toStrictEqual({ error: "quota_exceeded" });
  });

  it("los cambios exigen haber entrado hace menos de 10 minutos", async () => {
    const { secret } = await signUp();
    const [key] = (await keysOf(secret)).items;
    await age(secret, { createdAt: sql`now() - interval '10 minutes'` });
    const cookies = { [SESSION]: secret };
    const responses = [
      await send("POST", "/passkeys/options", { cookies }),
      await send("DELETE", `/passkeys/${key!.id}`, { cookies }),
      await send("POST", "/recovery-codes", { cookies }),
    ];
    expect(responses.map((response) => response.json())).toStrictEqual(
      responses.map(() => ({ error: "recent_login_required" })),
    );
    expect((await keysOf(secret)).recoveryCodesLeft).toBe(10);
  });

  it("sin sesión responde 401", async () => {
    const responses = [
      await app.inject({ method: "GET", url: "/v1/auth/passkeys" }),
      await send("POST", "/passkeys/options"),
      await send("DELETE", `/passkeys/${randomUUID()}`),
      await send("POST", "/recovery-codes"),
    ];
    expect(responses.map(statusOf)).toStrictEqual([401, 401, 401, 401]);
  });
});

function recover(code: string) {
  return send("POST", "/recovery", { payload: { code } });
}

describe("recuperar el acceso", () => {
  it("un código entra una vez, cierra lo demás y deja añadir otra llave", async () => {
    const { secret, codes } = await signUp();
    const typed = codes[0]!.toLowerCase().replaceAll("-", " ");
    const response = await recover(typed);
    expect(response.statusCode).toBe(204);
    const fresh = cookieOf(response, SESSION)?.value ?? "";
    expect((await session(secret)).statusCode).toBe(401);
    expect((await keysOf(fresh)).recoveryCodesLeft).toBe(9);
    const phone = new Authenticator(WEB);
    expect((await addKey(fresh, phone)).statusCode).toBe(204);
    expect((await login(phone)).statusCode).toBe(204);
    expect((await recover(codes[0]!)).statusCode).toBe(401);
  });

  it("el mismo código a la vez cuenta una sola vez", async () => {
    const { codes } = await signUp();
    const responses = await Promise.all([recover(codes[0]!), recover(codes[0]!)]);
    expect(responses.map(statusOf).toSorted()).toStrictEqual([204, 401]);
  });

  it("inventado o mal escrito responde lo mismo", async () => {
    const responses = await Promise.all(["AAAA-AAAA-AAAA-AAAA", "x", "' or 1=1"].map(recover));
    expect(responses.map((r) => [r.statusCode, r.json()])).toStrictEqual(
      responses.map(() => [401, { error: "unauthorized" }]),
    );
  });

  it("cambiar los códigos anula los anteriores", async () => {
    const { secret, codes } = await signUp();
    const response = await send("POST", "/recovery-codes", { cookies: { [SESSION]: secret } });
    const { recoveryCodes } = response.json() as { recoveryCodes: string[] };
    expect(recoveryCodes.length).toBe(10);
    const statuses = [await recover(codes[0]!), await recover(recoveryCodes[0]!)].map(statusOf);
    expect(statuses).toStrictEqual([401, 204]);
  });

  it("el de `admin` caduca en un día y solo vale el último", async () => {
    const { workspaceId, secret } = await signUp("perdida@example.com");
    const members = await membersByEmail(database.db, workspaceId, "Perdida@Example.com");
    expect(members).toStrictEqual([await userIdOf(secret)]);
    const userId = members[0]!;
    const first = await issueCode(database.db, userId);
    const second = await issueCode(database.db, userId);
    // No cuenta entre los que guarda la persona.
    expect((await keysOf(secret)).recoveryCodesLeft).toBe(10);
    expect([await recover(first), await recover(second)].map(statusOf)).toStrictEqual([401, 204]);
    const third = await issueCode(database.db, userId);
    await database.asOwner((owner) =>
      owner
        .update(recoveryCode)
        .set({ expiresAt: sql`now()` })
        .where(sql`${recoveryCode.expiresAt} is not null`),
    );
    expect((await recover(third)).statusCode).toBe(401);
  });

  it("`admin` no da códigos a quien no existe", async () => {
    await expect(issueCode(database.db, randomUUID())).rejects.toThrow("not_found");
  });
});

describe("origen", () => {
  it.each(["/login/options", "/signup/options", "/recovery", "/logout", "/passkeys/options"])(
    "%s exige el Origin de la web",
    async (path) => {
      const cookies = { [SESSION]: await signIn() };
      const payload = { code: "x" };
      const origins: Record<string, string>[] = [
        {},
        { origin: "null" },
        { origin: "https://evil.example" },
        { origin: `${WEB}.evil.example` },
      ];
      const responses = await Promise.all(
        origins.map((headers) => send("POST", path, { cookies, payload, headers })),
      );
      expect(responses.map(statusOf)).toStrictEqual([403, 403, 403, 403]);
      expect((await session(cookies[SESSION])).statusCode).toBe(200);
    },
  );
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
  it("borra la sesión", async () => {
    const secret = await signIn();
    const response = await send("POST", "/logout", { cookies: { [SESSION]: secret } });
    expect(response.statusCode).toBe(204);
    expect(cookieOf(response, SESSION)?.value).toBe("");
    expect((await session(secret)).statusCode).toBe(401);
  });

  it("cerrar todas borra las de esa persona, no las de otras", async () => {
    const { device, secret: here } = await signUp();
    const there = cookieOf(await login(device), SESSION)?.value ?? "";
    const other = await signIn();
    const response = await send("POST", "/logout-all", { cookies: { [SESSION]: here } });
    expect(response.statusCode).toBe(204);
    const statuses = [await session(here), await session(there), await session(other)];
    expect(statuses.map(statusOf)).toStrictEqual([401, 401, 200]);
  });
});

describe("workspaces con sesión", () => {
  it.each([
    ["owner", 201],
    ["editor", 201],
    ["viewer", 403],
  ] as const)("%s lee; crear un proyecto da %i", async (role, status) => {
    const secret = await signIn();
    const workspaceId = await joinAs(secret, role);
    expect((await list(workspaceId, secret)).statusCode).toBe(200);
    expect((await create(workspaceId, secret, { origin: WEB })).statusCode).toBe(status);
    expect((await session(secret)).json()).toMatchObject({
      workspaces: [{ id: workspaceId, name: "Equipo", role }],
    });
  });

  it("sin ser miembro, o con un id mal formado, responde 404", async () => {
    const workspaceId = await joinAs(await signIn(), "owner");
    const stranger = await signIn();
    expect((await list(workspaceId, stranger)).statusCode).toBe(404);
    expect((await list("x", stranger)).statusCode).toBe(404);
  });

  it("un cambio sin el Origin de la web da 403", async () => {
    const secret = await signIn();
    const workspaceId = await joinAs(secret, "owner");
    expect((await create(workspaceId, secret, {})).statusCode).toBe(403);
    const evil = await create(workspaceId, secret, { origin: "https://evil.example" });
    expect(evil.statusCode).toBe(403);
  });

  it("con Authorization, la cookie no cuenta", async () => {
    const secret = await signIn();
    const workspaceId = await joinAs(secret, "owner");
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
    const workspaceId = await joinAs(secret, "owner");
    const plain = buildApp(CONFIG, database.db, { rateLimit: RATE });
    const cookies = { [SESSION]: secret };
    const account = await plain.inject({ method: "GET", url: "/v1/auth/session" });
    const projects = await plain.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects`,
      cookies,
    });
    await plain.close();
    expect([account.statusCode, projects.statusCode]).toStrictEqual([404, 401]);
  });
});

describe("registro", () => {
  it("nunca escribe la query, el cuerpo ni las cookies", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const logged = buildApp({ ...CONFIG, logLevel: "trace" }, database.db, {
      rateLimit: RATE,
      login: { webOrigin: WEB },
      logStream: stream,
    });
    await logged.inject({
      method: "POST",
      url: "/v1/auth/recovery?x=query-secreta",
      headers: { origin: WEB },
      cookies: { [SESSION]: "cookie-secreta" },
      payload: { code: "codigo-secreto" },
    });
    await logged.close();
    expect(lines.join("")).toContain("/v1/auth/recovery");
    expect(lines.join("")).not.toContain("secret");
  });
});
