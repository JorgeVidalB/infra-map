import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import { alertFix, analysisRun, githubRepository, membership, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { FIX_STALE_MINUTES, MAX_FIX_FILES, MAX_PREPARING_FIXES } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import type { NewFix, PrepareResult } from "../github/fixes.ts";
import { GithubError } from "../github/http.ts";
import type { PullState } from "../github/pulls.ts";
import type { JobEnd, LaunchedJob } from "../jobs/launcher.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Arreglar avisos (ADR-061). El proceso se simula: aquí el test hace sus peticiones. Lo que se escribe en
// GitHub se prueba en `github/fixes.test.ts`, y el cálculo, en el analizador.

const COMMIT = "a".repeat(40);
const BLOB = "b".repeat(40);
const TLS = "security/tls-verification-disabled";
const COOKIE = "security/cookie-without-secure";
const DJANGO = "security/django-insecure-cookie";
const TEXT = "f({ rejectUnauthorized: false });\n";
const START = TEXT.indexOf("false");
const PATCH = { start: START, end: START + 5, text: "true" };
const IDENTITY = "identidad.de.google";

interface Process extends LaunchedJob {
  readonly end: (how?: JobEnd) => void;
}

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let processes: Process[];
let proposed: NewFix[];
let prepared: string[][];
let prepareAnswer: (() => PrepareResult) | undefined;
let read: () => Map<string, string> | "editing_disabled";
let proposeAnswer: () => number | "editing_disabled";
let pullState: PullState;

const blobsOf = (paths: readonly string[]) =>
  new Map(
    paths
      .filter((path) => path.endsWith(".js"))
      .map((path) => [path, { sha: BLOB, mode: "100644" as const }]),
  );

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  processes = [];
  proposed = [];
  prepared = [];
  prepareAnswer = undefined;
  read = () => new Map([[BLOB, TEXT]]);
  proposeAnswer = () => 12;
  pullState = "open";
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    editor: {
      client: fakeGithub().client,
      proposer: {
        propose: async () => ({ ok: false, problem: "no_changes" }),
        stateOf: async () => "open",
      },
      fixer: {
        prepare: async (_repo, { paths }) => {
          prepared.push([...paths]);
          return prepareAnswer?.() ?? { ok: true, commit: COMMIT, blobs: blobsOf(paths) };
        },
        read: async () => read(),
        propose: async (_repo, fix) => {
          proposed.push(fix);
          return proposeAnswer();
        },
        stateOf: async () => pullState,
      },
    },
    jobs: {
      opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
      verifyIdentity: async (token) => token === IDENTITY,
      checks: { read: async () => ({ allowed: true, items: [] }) },
      launcher: {
        run: (job, signal) =>
          new Promise((resolve) => {
            processes.push({ ...job, end: (how = "exited") => resolve(how) });
            signal.addEventListener("abort", () => resolve("killed"));
          }),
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

const finding = (ruleId: string, path: string, line?: number, severity = "warn") => ({
  ruleId,
  severity,
  location: { path, ...(line === undefined ? {} : { line }) },
});
const FINDINGS = [
  finding(TLS, "src/b.php", 4),
  finding(TLS, "src/a.js", 7),
  finding(TLS, "src/a.js", 1),
  finding(TLS, "src/a.js", 1),
  finding(TLS, "src/sin-linea.js"),
  finding(TLS, "src/info.js", 1, "info"),
  finding(COOKIE, "src/c.js", 1),
  finding(DJANGO, "src/d.js", 1),
];

async function setup({
  editorInstallationId = 7 as number | null,
  commitSha = COMMIT as string | null,
  findings = FINDINGS as object[],
} = {}) {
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
        graph: { findings },
        sizeBytes: 2,
        sha256: "a".repeat(64),
        commitSha,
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
const base = (team: Team) => `${team.workspaceId}/projects/${team.projectId}/fixes`;
const ask = (team: Team, ruleId = TLS, by = team.owner) =>
  call(by, "POST", base(team), { analysisId: team.analysisId, ruleId });
const refresh = (team: Team) => call(team.owner, "POST", `${base(team)}/refresh`);

const list = async (team: Team, by = team.owner) =>
  (
    (await call(by, "GET", `${team.workspaceId}/fixes`)).json() as {
      items: Record<string, unknown>[];
    }
  ).items;

const outcome = (response: Awaited<ReturnType<typeof call>>) =>
  response.statusCode < 300
    ? "ok"
    : `${response.statusCode} ${(response.json() as { error: string }).error}`;

/** Una petición del proceso, con la clave de su trabajo. */
const worker = (action: string, payload: object, process = processes.at(-1)!) =>
  app.inject({
    method: "POST",
    url: `/v1/jobs/${process.jobId}/${action}`,
    headers: { authorization: `Bearer ${process.secret}` },
    payload,
  });
const claim = (process?: Process) => worker("claim", { schemaVersion: "0.5.0" }, process);
const deliver = (patches: object[] = [PATCH], fixed = [1], path = "src/a.js") =>
  worker("fix", { files: [{ path, patches, fixed, pending: [] }] });

describe("arreglar", () => {
  it("prepara los archivos del mapa, comprueba los cambios y abre el PR", async () => {
    const team = await setup();
    const editor = await join(team.workspaceId, "editor");
    expect(outcome(await ask(team, TLS, editor))).toBe("ok");
    expect(prepared).toStrictEqual([["src/a.js", "src/b.php"]]);
    expect(await list(team)).toMatchObject([
      { state: "preparing", ruleId: TLS, url: null, fixed: [], pending: [], author: "Persona" },
    ]);
    const claimed = await claim();
    expect(claimed.json()).toStrictEqual({
      fix: { ruleId: TLS, files: [{ path: "src/a.js", text: TEXT, lines: [1, 7] }] },
    });
    expect(outcome(await claim())).toBe("404 not_found");
    expect(outcome(await deliver())).toBe("ok");
    expect(proposed).toMatchObject([
      {
        ruleId: TLS,
        commit: COMMIT,
        files: [{ path: "src/a.js", text: TEXT.replace("false", "true"), lines: [1] }],
        pending: [
          { path: "src/a.js", lines: [7] },
          { path: "src/b.php", lines: [4] },
        ],
      },
    ]);
    expect(await list(team)).toMatchObject([
      {
        state: "open",
        error: null,
        url: "https://github.com/nova/web/pull/12",
        fixed: [{ path: "src/a.js", lines: [1] }],
        pending: [
          { path: "src/a.js", lines: [7] },
          { path: "src/b.php", lines: [4] },
        ],
      },
    ]);
    // La clave ya no vale, y que el proceso acabe no cambia nada.
    expect(outcome(await deliver())).toBe("404 not_found");
    processes[0]?.end();
    expect(await list(team)).toMatchObject([{ state: "open" }]);
  });

  it.each([
    ["código inventado", [{ ...PATCH, text: "robar()" }], [1], "src/a.js"],
    ["otro sitio del archivo", [{ ...PATCH, start: 0, end: 5 }], [1], "src/a.js"],
    ["una línea que nadie pidió", [PATCH], [3], "src/a.js"],
    ["un archivo que nadie pidió", [PATCH], [1], "src/otro.js"],
    ["ningún cambio", [], [1], "src/a.js"],
  ])("si el proceso devuelve %s, no se propone nada", async (_name, patches, fixed, path) => {
    const team = await setup();
    await ask(team);
    await claim();
    expect(outcome(await deliver(patches, fixed, path))).toBe("ok");
    expect(proposed).toStrictEqual([]);
    expect(await list(team)).toMatchObject([{ state: "failed", error: "nothing_to_fix" }]);
    // Se puede repetir.
    expect(outcome(await ask(team))).toBe("ok");
  });

  it("uno por aviso, y pocos a la vez por workspace", async () => {
    const team = await setup();
    expect(MAX_PREPARING_FIXES).toBe(2);
    const both = await Promise.all([ask(team), ask(team)]);
    expect(both.map(outcome).toSorted()).toStrictEqual(["409 proposal_open", "ok"]);
    expect(outcome(await ask(team, COOKIE))).toBe("ok");
    expect(outcome(await ask(team, DJANGO))).toBe("409 fix_busy");
    expect(processes).toHaveLength(2);
    // Uno perdido deja sitio y se ve como fallido.
    await database.asOwner((db) =>
      db
        .update(alertFix)
        .set({ createdAt: sql`now() - make_interval(mins => ${FIX_STALE_MINUTES + 1})` })
        .where(eq(alertFix.ruleId, COOKIE)),
    );
    expect(await list(team)).toMatchObject([
      { ruleId: COOKIE, state: "failed", error: "timeout" },
      { ruleId: TLS, state: "preparing" },
    ]);
    expect((await claim(processes[1])).statusCode).toBe(404);
    expect(outcome(await ask(team, DJANGO))).toBe("ok");
  });

  it.each([
    [{ editorInstallationId: null }, "409 editing_disabled"],
    [{ commitSha: null }, "409 map_outdated"],
    [{ findings: [finding(COOKIE, "src/a.js", 1)] }, "422 nothing_to_fix"],
    [{ findings: [finding(TLS, "src/a.php", 1)] }, "422 nothing_to_fix"],
  ])("si no se puede (%o), lo dice sin lanzar nada", async (options, expected) => {
    const team = await setup(options);
    expect(outcome(await ask(team))).toBe(expected);
    expect(processes).toStrictEqual([]);
    expect(await list(team)).toStrictEqual([]);
  });

  it("si el código cambió, falta el permiso o GitHub falla, lo dice", async () => {
    const team = await setup();
    prepareAnswer = () => ({ ok: false, problem: "map_outdated" });
    expect(outcome(await ask(team))).toBe("409 map_outdated");
    prepareAnswer = () => {
      throw new GithubError("unavailable");
    };
    expect(outcome(await ask(team))).toBe("503 service_unavailable");
    prepareAnswer = () => ({ ok: false, problem: "editing_disabled" });
    expect(outcome(await ask(team))).toBe("409 editing_disabled");
    const { projects } = (
      await call(team.owner, "GET", `${team.workspaceId}/proposals`)
    ).json() as { projects: string[] };
    expect(projects).toStrictEqual([]);
  });

  it("con demasiados archivos, los que sobran quedan a mano", async () => {
    const many = Array.from({ length: MAX_FIX_FILES + 1 }, (_, index) =>
      finding(TLS, `src/${String(index).padStart(2, "0")}.js`, 1),
    );
    const team = await setup({ findings: many });
    await ask(team);
    expect(prepared[0]).toHaveLength(MAX_FIX_FILES);
    await claim();
    await deliver([PATCH], [1], "src/00.js");
    expect(proposed[0]?.pending).toHaveLength(MAX_FIX_FILES);
  });

  it("no pueden quien solo mira, un token ni otro workspace", async () => {
    const [team, other] = [await setup(), await setup()];
    const viewer = await join(team.workspaceId, "viewer");
    expect(outcome(await ask(team, TLS, viewer))).toBe("403 forbidden");
    const { token } = await createToken(database.db, {
      workspaceId: team.workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const byToken = await app.inject({
      method: "POST",
      url: `/v1/workspaces/${base(team)}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { analysisId: team.analysisId, ruleId: TLS },
    });
    expect(byToken.statusCode).toBe(403);
    expect(outcome(await ask({ ...other, projectId: team.projectId }))).toBe("404 not_found");
    expect(outcome(await ask({ ...other, analysisId: team.analysisId }))).toBe("404 not_found");
    expect((await ask(team, "security/env-file")).statusCode).toBe(400);
    expect(prepared).toStrictEqual([]);
  });
});

describe("el proceso", () => {
  it.each<[JobEnd, string]>([
    ["exited", "internal"],
    ["killed", "timeout"],
  ])("si acaba sin resultado (%s), el arreglo falla", async (how, error) => {
    const team = await setup();
    await ask(team);
    processes[0]?.end(how);
    await vi.waitFor(async () =>
      expect(await list(team)).toMatchObject([{ state: "failed", error }]),
    );
  });

  it("puede contar que falló, y GitHub puede fallar al leer o al proponer", async () => {
    const team = await setup();
    const states = async () => (await list(team)).map(({ error }) => error);
    await ask(team);
    expect(outcome(await worker("failure", { code: "timeout" }))).toBe("ok");
    expect(await states()).toStrictEqual(["timeout"]);

    read = () => {
      throw new GithubError("unavailable");
    };
    await ask(team);
    expect((await claim()).statusCode).toBe(204);
    expect(await states()).toStrictEqual(["github"]);

    read = () => new Map([[BLOB, TEXT]]);
    proposeAnswer = () => {
      throw new GithubError("rejected", 422);
    };
    await ask(team);
    await claim();
    expect(outcome(await deliver())).toBe("ok");
    expect(await states()).toStrictEqual(["github"]);
  });

  it("en la nube, su contenedor pide la clave una vez que demuestra quién es", async () => {
    const team = await setup();
    await ask(team);
    const { jobId } = processes[0]!;
    const key = (identity: string) =>
      app.inject({
        method: "POST",
        url: `/v1/jobs/${jobId}/key`,
        headers: { authorization: `Bearer ${identity}` },
      });
    expect((await key("otra")).statusCode).toBe(401);
    const { secret } = (await key(IDENTITY)).json() as { secret: string };
    expect((await claim()).statusCode).toBe(404);
    const container = { jobId, secret, end: () => {} };
    expect((await claim(container)).statusCode).toBe(200);
    expect((await key(IDENTITY)).statusCode).toBe(404);
  });
});

describe("seguir el PR", () => {
  it("guarda su estado, y al terminar deja pedir otro", async () => {
    const team = await setup();
    expect(outcome(await refresh(team))).toBe("ok");
    await ask(team);
    await claim();
    await deliver();
    expect(outcome(await ask(team))).toBe("409 proposal_open");
    pullState = "merged";
    expect(outcome(await refresh(team))).toBe("ok");
    expect(await list(team)).toMatchObject([{ state: "merged" }]);
    expect(outcome(await ask(team))).toBe("ok");
  });

  it("si quitaron el permiso, hay que activarlo otra vez", async () => {
    const team = await setup();
    await ask(team);
    await claim();
    await deliver();
    pullState = "disabled";
    expect(outcome(await refresh(team))).toBe("409 editing_disabled");
    expect(await list(team)).toMatchObject([{ state: "open" }]);
    expect(outcome(await ask(team, COOKIE))).toBe("409 editing_disabled");
  });
});
