import { createHash } from "node:crypto";
import { PassThrough } from "node:stream";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { githubOffer, githubRepository, membership, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { MAX_GITHUB_OFFERS, MAX_PROJECTS_PER_WORKSPACE } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import {
  type FakeGithub,
  fakeGithub,
  type FakeRepository,
  GITHUB_WEB_ORIGIN as WEB,
} from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Conectar repositorios de GitHub (ADR-055), contra un GitHub simulado.

const SESSION = "__Host-im_session";
const FLOW = "__Host-im_github";
const INSTALL_URL = "https://github.com/apps/infra-map-prueba/installations/new";

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let github: FakeGithub;
let logs = "";

interface Team {
  readonly workspaceId: string;
  readonly owner: Person;
}

async function join(workspaceId: string, role: Role): Promise<Person> {
  const person = await newPerson(database);
  await database.asOwner((owner) =>
    owner.insert(membership).values({ workspaceId, userId: person.userId, role }),
  );
  return person;
}

async function newTeam(): Promise<Team> {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  return { workspaceId, owner: await join(workspaceId, "owner") };
}

type Method = "GET" | "POST" | "DELETE";

function call(
  person: Person,
  method: Method,
  url: string,
  payload?: object,
  headers: Record<string, string> = { origin: WEB },
) {
  return app.inject({
    method,
    url: `/v1${url}`,
    headers,
    cookies: { [SESSION]: person.secret },
    ...(payload === undefined ? {} : { payload }),
  });
}

const base = (team: Team) => `/workspaces/${team.workspaceId}/github`;

type Reply = Awaited<ReturnType<typeof call>>;

function flowCookie(response: Reply): string {
  return response.cookies.find((cookie) => cookie.name === FLOW)?.value ?? "";
}

/** Una visita del navegador que vuelve de GitHub: sin `Origin`. */
function visit(person: Person | undefined, path: string, flow: string) {
  return app.inject({
    method: "GET",
    url: `/v1/github${path}`,
    cookies: {
      ...(person === undefined ? {} : { [SESSION]: person.secret }),
      ...(flow === "" ? {} : { [FLOW]: flow }),
    },
  });
}

async function start({ workspaceId, owner }: Team, install = false) {
  const response = await call(owner, "POST", `/workspaces/${workspaceId}/github/connect`, {
    install,
  });
  const flow = flowCookie(response);
  return { response, flow, state: flow.split(".")[0] ?? "" };
}

/** Todo el recorrido: empezar, confirmar en GitHub y volver. */
async function authorizeIn(team: Team) {
  const { flow, state } = await start(team);
  return visit(team.owner, `/callback?code=bueno&state=${state}`, flow);
}

function repo(id: number, fullName: string): FakeRepository {
  return { id, full_name: fullName, private: true };
}

async function available(team: Team, person = team.owner) {
  const response = await call(person, "GET", `${base(team)}/available`);
  return (response.json() as { items: { fullName: string; connected: boolean }[] }).items;
}

const connect = (team: Team, body: object, person = team.owner) =>
  call(person, "POST", `${base(team)}/repositories`, body);

async function connections(team: Team) {
  const response = await call(team.owner, "GET", `${base(team)}/repositories`);
  return response.json() as {
    enabled: boolean;
    items: { id: string; fullName: string; project: { id: string; name: string } }[];
  };
}

const outcomeUrl = (team: Team, outcome: string) =>
  `${WEB}/w/${team.workspaceId}/repositorios?github=${outcome}`;

const OPTIONS = { rateLimit: { write: 100_000, read: 100_000 }, login: { webOrigin: WEB } };

beforeAll(async () => {
  database = await testDatabase();
});

beforeEach(async () => {
  github = fakeGithub();
  github.installations = [
    { id: 7, repositories: [repo(101, "nova/web"), repo(102, "nova/api")] },
    { id: 8, suspended_at: "2026-12-01T00:00:00Z", repositories: [repo(103, "otra/oculta")] },
  ];
  logs = "";
  const logStream = new PassThrough();
  logStream.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  app = buildApp({ logLevel: "info", graphMaxBytes: 64 * 1024 }, database.db, {
    ...OPTIONS,
    github: github.client,
    logStream,
  });
  await app.ready();
});

afterAll(async () => {
  await database.close();
});

describe("empezar", () => {
  it("devuelve la página de GitHub con state y PKCE, atados a este navegador", async () => {
    const { response, flow, state } = await start(await newTeam());
    expect(response.statusCode).toBe(200);
    const url = new URL((response.json() as { url: string }).url);
    const verifier = flow.split(".")[1] ?? "";
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: "app-de-prueba",
      redirect_uri: `${WEB}/api/v1/github/callback`,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    expect(response.cookies.find((cookie) => cookie.name === FLOW)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
    });
  });

  it("puede ir directamente a elegir repositorios en GitHub", async () => {
    const { response } = await start(await newTeam(), true);
    expect(response.json()).toStrictEqual({ url: INSTALL_URL });
  });

  it("exige el origen de la web", async () => {
    const team = await newTeam();
    const response = await call(
      team.owner,
      "POST",
      `${base(team)}/connect`,
      { install: false },
      { origin: "https://mala.example.com" },
    );
    expect(response.statusCode).toBe(403);
  });
});

describe("volver de GitHub", () => {
  it("ofrece lo que la persona ve, sin las instalaciones suspendidas", async () => {
    const team = await newTeam();
    const response = await authorizeIn(team);
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe(outcomeUrl(team, "listo"));
    expect(flowCookie(response)).toBe("");
    expect(await available(team)).toStrictEqual([
      { githubId: 102, fullName: "nova/api", private: true, connected: false },
      { githubId: 101, fullName: "nova/web", private: true, connected: false },
    ]);
  });

  it("canjea el código con el verificador y anula el permiso al terminar", async () => {
    const team = await newTeam();
    const { flow, state } = await start(team);
    await visit(team.owner, `/callback?code=bueno&state=${state}`, flow);
    expect(github.bodies[0]).toMatchObject({ code_verifier: flow.split(".")[1] });
    expect(github.calls.at(-1)).toBe("DELETE /applications/app-de-prueba/token");
    expect(github.liveTokens.size).toBe(0);
  });

  it("anula el permiso también si GitHub falla a medias", async () => {
    github.failWith = 502;
    const team = await newTeam();
    const response = await authorizeIn(team);
    expect(response.headers.location).toBe(outcomeUrl(team, "error"));
    expect(github.liveTokens.size).toBe(0);
  });

  it("si no se puede anular, lo registra y sigue", async () => {
    github.revokeFails = true;
    const team = await newTeam();
    expect((await authorizeIn(team)).headers.location).toBe(outcomeUrl(team, "listo"));
    expect(logs).toContain("no confirmó que anuló el permiso");
  });

  it("no registra el código, el permiso ni el secreto de la app", async () => {
    const team = await newTeam();
    await authorizeIn(team);
    expect(logs).toContain("/v1/github/callback");
    expect(logs).not.toMatch(/bueno|permiso-1|secreto-de-prueba/);
  });

  it("rechaza un state ajeno sin hablar con GitHub", async () => {
    const team = await newTeam();
    const { flow } = await start(team);
    const response = await visit(team.owner, `/callback?code=bueno&state=${"x".repeat(43)}`, flow);
    expect(response.headers.location).toBe(outcomeUrl(team, "caducado"));
    expect(github.calls).toStrictEqual([]);
  });

  it.each([
    ["sin la cookie de la conexión", "owner", false],
    ["sin sesión", undefined, true],
  ])("%s vuelve a la lista de workspaces", async (_case, who, withFlow) => {
    const team = await newTeam();
    const { flow, state } = await start(team);
    const response = await visit(
      who === undefined ? undefined : team.owner,
      `/callback?code=bueno&state=${state}`,
      withFlow ? flow : "",
    );
    expect(response.headers.location).toBe(`${WEB}/w`);
    expect(github.calls).toStrictEqual([]);
  });

  it("quien no es dueño no puede terminarla con la cookie de otro", async () => {
    const team = await newTeam();
    const editor = await join(team.workspaceId, "editor");
    const { flow, state } = await start(team);
    const response = await visit(editor, `/callback?code=bueno&state=${state}`, flow);
    expect(response.headers.location).toBe(`${WEB}/w`);
    expect(github.calls).toStrictEqual([]);
  });

  it.each([
    ["error=access_denied", "cancelado"],
    ["code=malo", "error"],
    ["code=a%20b", "error"],
    ["code=bueno&code=bueno", "error"],
    ["", "error"],
  ])("con %j acaba en %s", async (query, outcome) => {
    const team = await newTeam();
    const { flow, state } = await start(team);
    const response = await visit(team.owner, `/callback?${query}&state=${state}`, flow);
    expect(response.headers.location).toBe(outcomeUrl(team, outcome));
  });

  it("una respuesta con otra forma no llega a la base", async () => {
    github.installations = [{ id: 7, repositories: [repo(1, "<script>/x")] }];
    const team = await newTeam();
    expect((await authorizeIn(team)).headers.location).toBe(outcomeUrl(team, "error"));
    expect(await available(team)).toStrictEqual([]);
  });

  it("recorre las páginas hasta el máximo", async () => {
    const many = Array.from({ length: MAX_GITHUB_OFFERS + 150 }, (_, i) => repo(i + 1, `n/r${i}`));
    github.installations = [{ id: 7, repositories: many }];
    const team = await newTeam();
    await authorizeIn(team);
    expect(await available(team)).toHaveLength(MAX_GITHUB_OFFERS);
    expect(github.calls.filter((item) => item.endsWith("/repositories"))).toHaveLength(10);
  });
});

describe("instalar la app", () => {
  it("la primera vez lleva a instalarla, y al volver confirma otra vez", async () => {
    const installed = github.installations;
    github.installations = [];
    const team = await newTeam();
    const first = await authorizeIn(team);
    expect(first.headers.location).toBe(INSTALL_URL);

    github.installations = installed;
    // El id que llega en la URL se puede falsificar: no se lee.
    const setup = await visit(
      team.owner,
      "/setup?installation_id=999&setup_action=install",
      flowCookie(first),
    );
    const next = new URL(String(setup.headers.location));
    expect(next.pathname).toBe("/login/oauth/authorize");
    const last = await visit(
      team.owner,
      `/callback?code=bueno&state=${next.searchParams.get("state") ?? ""}`,
      flowCookie(setup),
    );
    expect(last.headers.location).toBe(outcomeUrl(team, "listo"));
    expect(await available(team)).toHaveLength(2);
  });

  it("si la instalación espera aprobación, no da vueltas", async () => {
    github.installations = [];
    const team = await newTeam();
    const setup = await visit(team.owner, "/setup", flowCookie(await authorizeIn(team)));
    const state = new URL(String(setup.headers.location)).searchParams.get("state") ?? "";
    const last = await visit(team.owner, `/callback?code=bueno&state=${state}`, flowCookie(setup));
    expect(last.headers.location).toBe(outcomeUrl(team, "listo"));
    expect(await available(team)).toStrictEqual([]);
  });

  it("sin una conexión empezada no hace nada", async () => {
    const { owner } = await newTeam();
    const response = await visit(owner, "/setup?installation_id=7", "");
    expect(response.headers.location).toBe(`${WEB}/w`);
  });
});

describe("conectar y desconectar", () => {
  it("crea un proyecto con el nombre del repositorio", async () => {
    const team = await newTeam();
    await authorizeIn(team);
    const response = await connect(team, { githubId: 101 });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ fullName: "nova/web", project: { name: "web" } });
    expect(await connections(team)).toMatchObject({
      enabled: true,
      items: [{ fullName: "nova/web", project: { name: "web" } }],
    });
    expect((await available(team)).map((item) => item.connected)).toStrictEqual([false, true]);
  });

  it("si el nombre está cogido, usa dueño/repo", async () => {
    const team = await newTeam();
    await call(team.owner, "POST", `/workspaces/${team.workspaceId}/projects`, { name: "web" });
    await authorizeIn(team);
    expect((await connect(team, { githubId: 101 })).json()).toMatchObject({
      project: { name: "nova/web" },
    });
  });

  it("usa un proyecto que ya existe, una sola vez", async () => {
    const team = await newTeam();
    const url = `/workspaces/${team.workspaceId}/projects`;
    const { id: projectId } = (await call(team.owner, "POST", url, { name: "Tienda" })).json() as {
      id: string;
    };
    await authorizeIn(team);
    expect((await connect(team, { githubId: 101, projectId })).statusCode).toBe(201);
    const second = await connect(team, { githubId: 102, projectId });
    expect([second.statusCode, second.json()]).toStrictEqual([409, { error: "already_exists" }]);
  });

  it("no conecta dos veces el mismo repositorio ni deja un proyecto de más", async () => {
    const team = await newTeam();
    await authorizeIn(team);
    const all = await Promise.all([
      connect(team, { githubId: 101 }),
      connect(team, { githubId: 101 }),
    ]);
    expect(all.map((item) => item.statusCode).toSorted()).toStrictEqual([201, 409]);
    const projects = await call(team.owner, "GET", `/workspaces/${team.workspaceId}/projects`);
    expect((projects.json() as { items: unknown[] }).items).toHaveLength(1);
  });

  it("solo conecta lo que GitHub confirmó a esa persona en ese workspace", async () => {
    const team = await newTeam();
    const other = await newTeam();
    const partner = await join(team.workspaceId, "owner");
    await authorizeIn(team);
    const replies = await Promise.all([
      connect(team, { githubId: 103 }),
      connect(team, { githubId: 101 }, partner),
      connect(other, { githubId: 101 }),
    ]);
    expect(replies.map((item) => item.statusCode)).toStrictEqual([404, 404, 404]);
  });

  it("no acepta el proyecto de otro workspace", async () => {
    const team = await newTeam();
    const other = await newTeam();
    const url = `/workspaces/${other.workspaceId}/projects`;
    const { id: projectId } = (await call(other.owner, "POST", url, { name: "Ajeno" })).json() as {
      id: string;
    };
    await authorizeIn(team);
    expect((await connect(team, { githubId: 101, projectId })).statusCode).toBe(404);
  });

  it("respeta la cuota de proyectos", async () => {
    const team = await newTeam();
    await database.asOwner((owner) =>
      owner.execute(sql`insert into project (workspace_id, name)
        select ${team.workspaceId}, 'p' || n from generate_series(1, ${MAX_PROJECTS_PER_WORKSPACE}::int) n`),
    );
    await authorizeIn(team);
    expect((await connect(team, { githubId: 101 })).json()).toStrictEqual({
      error: "quota_exceeded",
    });
  });

  it("una lista caducada no sirve, y la siguiente la borra", async () => {
    const team = await newTeam();
    await authorizeIn(team);
    await database.asOwner((owner) =>
      owner.update(githubOffer).set({ expiresAt: new Date(Date.now() - 1000) }),
    );
    expect(await available(team)).toStrictEqual([]);
    expect((await connect(team, { githubId: 101 })).statusCode).toBe(404);
    await authorizeIn(await newTeam());
    const left = await database.asOwner((owner) =>
      owner.$count(githubOffer, eq(githubOffer.workspaceId, team.workspaceId)),
    );
    expect(left).toBe(0);
  });

  it("al salir del workspace se borra la lista de esa persona", async () => {
    const team = await newTeam();
    const partner = await join(team.workspaceId, "owner");
    await authorizeIn({ ...team, owner: partner });
    await call(team.owner, "DELETE", `/workspaces/${team.workspaceId}/members/${partner.userId}`);
    const left = await database.asOwner((owner) =>
      owner.$count(githubOffer, eq(githubOffer.userId, partner.userId)),
    );
    expect(left).toBe(0);
  });

  it("desconectar conserva el proyecto", async () => {
    const team = await newTeam();
    await authorizeIn(team);
    const { id, project } = (await connect(team, { githubId: 101 })).json() as {
      id: string;
      project: { id: string };
    };
    const url = `${base(team)}/repositories/${id}`;
    const other = await newTeam();
    expect((await call(other.owner, "DELETE", url)).statusCode).toBe(404);
    expect((await call(team.owner, "DELETE", url)).statusCode).toBe(204);
    expect((await call(team.owner, "DELETE", url)).statusCode).toBe(404);
    expect((await connections(team)).items).toStrictEqual([]);
    const kept = `/workspaces/${team.workspaceId}/projects/${project.id}`;
    expect((await call(team.owner, "GET", kept)).statusCode).toBe(200);
  });
});

describe("permisos", () => {
  const ID = "00000000-0000-4000-8000-000000000000";
  const OWNER_ONLY: [Method, string, object?][] = [
    ["POST", "/connect", { install: false }],
    ["GET", "/available"],
    ["POST", "/repositories", { githubId: 101 }],
    ["DELETE", `/repositories/${ID}`],
  ];

  it.each(OWNER_ONLY)("%s %s es solo del dueño", async (method, path, body) => {
    const team = await newTeam();
    const editor = await join(team.workspaceId, "editor");
    expect((await call(editor, method, base(team) + path, body)).statusCode).toBe(403);
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const withToken = await app.inject({
      method,
      url: `/v1${base(team)}${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { payload: body }),
    });
    expect(withToken.statusCode).toBe(403);
  });

  it("un lector ve lo conectado", async () => {
    const team = await newTeam();
    const viewer = await join(team.workspaceId, "viewer");
    expect((await call(viewer, "GET", `${base(team)}/repositories`)).statusCode).toBe(200);
  });
});

describe("sin GitHub configurado", () => {
  it("lo dice, y no hay más rutas", async () => {
    const plain = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, OPTIONS);
    const team = await newTeam();
    const cookies = { [SESSION]: team.owner.secret };
    const list = await plain.inject({ url: `/v1${base(team)}/repositories`, cookies });
    expect(list.json()).toStrictEqual({ enabled: false, items: [] });
    const others = await Promise.all([
      plain.inject({ url: `/v1${base(team)}/available`, cookies }),
      plain.inject({ url: "/v1/github/callback", cookies }),
    ]);
    expect(others.map((item) => item.statusCode)).toStrictEqual([404, 404]);
    await plain.close();
  });
});

/** Un repositorio conectado que después nos quitaron, y que ahora está en otra instalación. */
async function lost() {
  const team = await newTeam();
  await authorizeIn(team);
  const first = (await connect(team, { githubId: 101 })).json() as { project: { id: string } };
  await database.asOwner((owner) =>
    owner
      .update(githubRepository)
      .set({ access: "removed" })
      .where(eq(githubRepository.workspaceId, team.workspaceId)),
  );
  github.installations = [{ id: 9, repositories: [repo(101, "nova/web-nueva")] }];
  return { team, project: first.project };
}

describe("si en GitHub nos quitaron el repositorio (ADR-057, K5)", () => {
  it("se ve, y conectarlo otra vez lo devuelve a su proyecto", async () => {
    const { team, project } = await lost();
    expect((await connections(team)).items).toMatchObject([{ access: "removed", project }]);
    // Con la lista de antes no basta: hay que volver a pasar por GitHub.
    await authorizeIn(team);
    expect(await available(team)).toMatchObject([{ githubId: 101, connected: false }]);
    const again = await connect(team, { githubId: 101 });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toMatchObject({ access: "ok", fullName: "nova/web-nueva", project });
    expect((await connections(team)).items).toHaveLength(1);
    const [row] = await database.asOwner((owner) =>
      owner
        .select()
        .from(githubRepository)
        .where(eq(githubRepository.workspaceId, team.workspaceId)),
    );
    expect(row).toMatchObject({ installationId: 9, access: "ok", seenCommitSha: null });
  });

  it("no se puede pasar a otro proyecto sin desconectarlo antes", async () => {
    const { team } = await lost();
    await authorizeIn(team);
    const other = await call(team.owner, "POST", `/workspaces/${team.workspaceId}/projects`, {
      name: "Otro",
    });
    const { id } = other.json() as { id: string };
    const response = await connect(team, { githubId: 101, projectId: id });
    expect(response.json()).toStrictEqual({ error: "already_exists" });
  });
});
