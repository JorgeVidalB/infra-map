import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.ts";
import { randomSecret } from "../auth/secret.ts";
import { leaseJobs, noteCommit } from "../db/jobs.ts";
import { analysisJob, analysisRun, githubRepository, membership, type Role } from "../db/schema.ts";
import { createProject } from "../db/projects.ts";
import { createWorkspace } from "../db/workspaces.ts";
import {
  AUTO_ANALYSIS_PAUSE_MINUTES,
  MAX_ANALYSES_PER_PROJECT,
  MAX_RUNNING_JOBS,
  MAX_RUNNING_JOBS_PER_WORKSPACE,
} from "../domain/limits.ts";
import type { OpenResult } from "../github/repository.ts";
import type { JobEnd, LaunchedJob } from "../jobs/launcher.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";
import { newPerson, type Person } from "../test/people.ts";

// Análisis en segundo plano (ADR-056). El proceso se simula: aquí el test hace sus peticiones. El de
// verdad se prueba en `apps/analyzer/src/worker`, y cómo se lanza, en `jobs/launcher.test.ts`.

const EXAMPLE = readFileSync(
  new URL("../../../../packages/graph-schema/examples/nova-store.graph.json", import.meta.url),
  "utf8",
);
const VERSION = (JSON.parse(EXAMPLE) as { schemaVersion: string }).schemaVersion;
const COMMIT = "c".repeat(40);
const OPENED = { ok: true, token: "permiso", fullName: "nova/web", commit: COMMIT } as const;

const NO_CHANGES = {
  nodesAdded: 0,
  nodesRemoved: 0,
  nodesChanged: 0,
  edgesAdded: 0,
  edgesRemoved: 0,
  problemsAdded: 0,
  problemsRemoved: 0,
};

/** El token de identidad que aquí se da por bueno; el de verdad se prueba en `google/`. */
const IDENTITY = "identidad.de.google";

interface Process extends LaunchedJob {
  /** El proceso acaba. */
  readonly end: (how?: JobEnd) => void;
}

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let processes: Process[] = [];
let opened: OpenResult = OPENED;
let discarded: string[] = [];

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  processes = [];
  discarded = [];
  opened = OPENED;
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 * 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    jobs: {
      opener: {
        open: async () => opened,
        discard: async (token) => void discarded.push(token),
      },
      verifyIdentity: async (token) => token === IDENTITY,
      launcher: {
        run: (job, signal) =>
          new Promise((resolve) => {
            processes.push({ ...job, end: (how = "exited") => resolve(how) });
            // La API puede haberse cerrado mientras se repartía.
            if (signal.aborted) resolve("killed");
            signal.addEventListener("abort", () => resolve("killed"));
          }),
      },
    },
  });
});

afterEach(async () => {
  await app.close();
  await database.asOwner((owner) => owner.delete(analysisJob));
});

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

let nextGithubId = 1;

/** Un proyecto con repositorio. */
async function connected({ workspaceId }: Team): Promise<string> {
  nextGithubId += 1;
  const githubId = nextGithubId;
  const { id } = await createProject(database.db, workspaceId, `web-${githubId}`);
  await database.asOwner((owner) =>
    owner
      .insert(githubRepository)
      .values({ workspaceId, projectId: id, githubId, installationId: 1, fullName: "nova/web" }),
  );
  return id;
}

function call(person: Person, method: "GET" | "POST" | "DELETE", url: string) {
  return app.inject({
    method,
    url: `/v1/workspaces/${url}`,
    headers: { origin: WEB },
    cookies: { "__Host-im_session": person.secret },
  });
}

const request = ({ workspaceId, owner }: Team, projectId: string, person = owner) =>
  call(person, "POST", `${workspaceId}/projects/${projectId}/jobs`);

async function jobsOf({ workspaceId, owner }: Team) {
  const response = await call(owner, "GET", `${workspaceId}/jobs`);
  return (response.json() as { items: Record<string, unknown>[] }).items;
}

/** El proceso número `count` que se lanza. */
function launched(count = 1): Promise<Process> {
  return vi.waitFor(() => {
    const process = processes[count - 1];
    if (process === undefined) throw new Error("aún no se ha lanzado");
    return process;
  });
}

function work(
  { jobId, secret }: LaunchedJob,
  action: "claim" | "result" | "failure",
  payload: string | object = { schemaVersion: VERSION },
) {
  return app.inject({
    method: "POST",
    url: `/v1/jobs/${jobId}/${action}`,
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    payload,
  });
}

/** Hace como si hubiera pasado la espera del reintento. */
function skipWait() {
  return database.asOwner((owner) => owner.update(analysisJob).set({ runAfter: sql`now()` }));
}

describe("pedir un análisis", () => {
  it("se lanza, entrega el permiso y guarda el mapa con su commit", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    expect((await request(team, projectId)).statusCode).toBe(202);
    const process = await launched();
    expect(await jobsOf(team)).toMatchObject([{ projectId, state: "running", error: null }]);

    const claimed = await work(process, "claim");
    expect(claimed.statusCode).toBe(200);
    expect(claimed.json()).toStrictEqual({
      token: "permiso",
      fullName: "nova/web",
      commit: COMMIT,
    });
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(204);
    expect(await jobsOf(team)).toMatchObject([{ state: "done", error: null, unchanged: false }]);
    const runs = await database.asOwner((owner) =>
      owner.select().from(analysisRun).where(eq(analysisRun.projectId, projectId)),
    );
    expect(runs).toMatchObject([{ commitSha: COMMIT }]);
    const { workspaceId, owner } = team;
    const graph = await call(owner, "GET", `${workspaceId}/projects/${projectId}/graph`);
    expect(graph.json()).toStrictEqual(JSON.parse(EXAMPLE));
  });

  it("con uno en curso no añade otro", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    await Promise.all([request(team, projectId), request(team, projectId)]);
    await launched();
    await request(team, projectId);
    expect(await jobsOf(team)).toHaveLength(1);
    expect(processes).toHaveLength(1);
  });

  it("si no han cambiado ni el código ni las reglas, no lo analiza otra vez y anula el permiso", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    const versions = { schemaVersion: VERSION, analyzerVersion: "1.0.0+aaa" };
    const map = JSON.parse(EXAMPLE) as { analysis: { generator: { version: string } } };
    map.analysis.generator.version = versions.analyzerVersion;
    await request(team, projectId);
    const first = await launched();
    await work(first, "claim", versions);
    await work(first, "result", map);
    first.end();

    await request(team, projectId);
    const second = await launched(2);
    expect((await work(second, "claim", versions)).statusCode).toBe(204);
    expect(discarded).toStrictEqual(["permiso"]);
    expect(await jobsOf(team)).toMatchObject([{ state: "done", unchanged: true }]);
    second.end();

    // Con otra versión del contrato, sí: el mapa puede salir distinto.
    await request(team, projectId);
    const third = await launched(3);
    const newer = { ...versions, schemaVersion: "99.0.0" };
    expect((await work(third, "claim", newer)).statusCode).toBe(200);
  });

  it.each([
    ["con otro analizador", "1.0.0+aaa", "1.0.0+bbb"],
    ["si no se sabe con cuál se hizo", "1.0.0", "1.0.0"],
    ["si el proceso no dice el suyo", "1.0.0+aaa", undefined],
  ])(
    "%s lo repite aunque el código sea igual (ADR-070)",
    async (_name, before, analyzerVersion) => {
      const team = await newTeam();
      const projectId = await connected(team);
      const map = JSON.parse(EXAMPLE) as { analysis: { generator: { version: string } } };
      map.analysis.generator.version = before;
      await request(team, projectId);
      const first = await launched();
      await work(first, "claim");
      await work(first, "result", map);
      first.end();
      await request(team, projectId);
      const again = await work(await launched(2), "claim", {
        schemaVersion: VERSION,
        ...(analyzerVersion !== undefined && { analyzerVersion }),
      });
      expect(again.statusCode).toBe(200);
    },
  );

  it("pueden dueños y editores; un lector solo lo ve", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    const viewer = await join(team.workspaceId, "viewer");
    const editor = await join(team.workspaceId, "editor");
    expect((await request(team, projectId, viewer)).statusCode).toBe(403);
    expect((await request(team, projectId, editor)).statusCode).toBe(202);
    const seen = await call(viewer, "GET", `${team.workspaceId}/jobs`);
    expect(seen.json()).toMatchObject({ enabled: true, items: [{ projectId }] });
  });

  it("404 sin repositorio o en otro workspace", async () => {
    const team = await newTeam();
    const other = await newTeam();
    const { id } = await createProject(database.db, team.workspaceId, "sin repositorio");
    expect((await request(team, id)).statusCode).toBe(404);
    expect((await request(team, await connected(other))).statusCode).toBe(404);
    expect((await request(team, randomUUID())).statusCode).toBe(404);
  });

  it("borrar el proyecto o desconectar cancela el análisis", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    await request(team, projectId);
    const process = await launched();
    await work(process, "claim");
    await call(team.owner, "DELETE", `${team.workspaceId}/projects/${projectId}`);
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(404);
    expect((await work(process, "failure", { code: "internal" })).statusCode).toBe(404);
    expect(await jobsOf(team)).toStrictEqual([]);
  });
});

async function newRun() {
  const team = await newTeam();
  const projectId = await connected(team);
  const next = processes.length + 1;
  await request(team, projectId);
  return { team, projectId, process: await launched(next) };
}

/** Un proyecto con su primer mapa ya guardado. */
async function analyzed() {
  const { team, projectId, process } = await newRun();
  await work(process, "claim");
  await work(process, "result", EXAMPLE);
  process.end();
  return { team, projectId };
}

describe("el proceso", () => {
  it("su clave sirve una vez, para su trabajo y mientras corre", async () => {
    const { team, process } = await newRun();
    // Subir sin haber pedido el trabajo no vale.
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(404);
    expect((await work({ ...process, secret: randomSecret() }, "claim")).statusCode).toBe(404);
    expect((await work({ ...process, secret: "corta" }, "claim")).statusCode).toBe(401);
    expect((await work({ ...process, jobId: randomUUID() }, "claim")).statusCode).toBe(404);
    expect((await work({ ...process, jobId: "x" }, "claim")).statusCode).toBe(404);
    expect((await work(process, "claim")).statusCode).toBe(200);
    expect((await work(process, "claim")).statusCode).toBe(404);
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(204);
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(404);
    // Y no abre nada más de la API.
    const other = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${team.workspaceId}/projects`,
      headers: { authorization: `Bearer ${process.secret}` },
    });
    expect(other.statusCode).toBe(401);
  });

  it("un mapa no válido no se guarda", async () => {
    const { projectId, process } = await newRun();
    await work(process, "claim");
    expect((await work(process, "result", { nodes: [] })).statusCode).toBe(422);
    const count = await database.asOwner((owner) =>
      owner.$count(analysisRun, eq(analysisRun.projectId, projectId)),
    );
    expect(count).toBe(0);
  });

  it.each(["too_large", "timeout", "internal"])("%s es definitivo", async (code) => {
    const { team, projectId, process } = await newRun();
    await work(process, "claim");
    expect((await work(process, "failure", { code })).statusCode).toBe(204);
    expect(await jobsOf(team)).toMatchObject([{ state: "failed", error: code }]);
    // Se puede pedir otra vez a mano.
    process.end();
    await request(team, projectId);
    await launched(2);
  });

  it("solo cuenta fallos conocidos", async () => {
    const { process } = await newRun();
    expect((await work(process, "failure", { code: "no_access" })).statusCode).toBe(400);
    expect((await work(process, "failure", { code: "x", detalle: "y" })).statusCode).toBe(400);
  });

  it.each([
    ["no_access", "removed"],
    ["suspended", "suspended"],
  ] as const)("si GitHub dice %s, el repositorio queda %s", async (problem, access) => {
    opened = { ok: false, problem };
    const { team, projectId, process } = await newRun();
    await work(process, "claim");
    process.end();
    expect(await jobsOf(team)).toMatchObject([{ state: "failed", error: "no_access" }]);
    const [repo] = await database.asOwner((owner) =>
      owner.select().from(githubRepository).where(eq(githubRepository.projectId, projectId)),
    );
    expect(repo?.access).toBe(access);
    // Quitado, solo sirve conectarlo otra vez; suspendido, se puede pedir.
    const status = access === "removed" ? 404 : 202;
    expect((await request(team, projectId)).statusCode).toBe(status);
  });

  it.each(["no_access", "empty"] as const)(
    "si GitHub dice %s, no se reintenta",
    async (problem) => {
      opened = { ok: false, problem };
      const { team, process } = await newRun();
      expect((await work(process, "claim")).statusCode).toBe(204);
      expect(await jobsOf(team)).toMatchObject([{ state: "failed", error: problem }]);
    },
  );
});

describe("reintentos y límites", () => {
  it("si GitHub no responde, lo intenta tres veces", async () => {
    opened = { ok: false, problem: "github" };
    const team = await newTeam();
    const projectId = await connected(team);
    await request(team, projectId);
    for (const attempt of [1, 2, 3]) {
      // oxlint-disable no-await-in-loop -- un intento va detrás de otro
      const process = await launched(attempt);
      await work(process, "claim");
      const state = attempt < 3 ? "queued" : "failed";
      expect(await jobsOf(team)).toMatchObject([{ state }]);
      await skipWait();
      process.end();
      // oxlint-enable no-await-in-loop
    }
    expect(await jobsOf(team)).toMatchObject([{ state: "failed", error: "github" }]);
  });

  it("un proceso que se cae vuelve a la cola; uno que se pasa de tiempo, no", async () => {
    const team = await newTeam();
    const projectId = await connected(team);
    await request(team, projectId);
    (await launched()).end();
    await vi.waitFor(async () => expect(await jobsOf(team)).toMatchObject([{ state: "queued" }]));
    await skipWait();
    await request(team, projectId);
    (await launched(2)).end("killed");
    await vi.waitFor(async () =>
      expect(await jobsOf(team)).toMatchObject([{ state: "failed", error: "timeout" }]),
    );
  });

  it("al cerrar la API, el trabajo vuelve a la cola", async () => {
    const team = await newTeam();
    await request(team, await connected(team));
    await launched();
    await app.close();
    const rows = await database.asOwner((owner) => owner.select().from(analysisJob));
    expect(rows).toMatchObject([{ state: "queued", attempts: 1, secretHash: null }]);
  });

  it("un trabajo sin noticias se da por perdido y se reparte otra vez con otra clave", async () => {
    const team = await newTeam();
    await request(team, await connected(team));
    const lost = await launched();
    await database.asOwner((owner) => owner.update(analysisJob).set({ leaseUntil: sql`now()` }));
    expect((await leaseJobs(database.db)).jobs).toStrictEqual([]);
    expect((await work(lost, "claim")).statusCode).toBe(404);
    await skipWait();
    const { jobs, pending } = await leaseJobs(database.db);
    expect(jobs.map((job) => job.jobId)).toStrictEqual([lost.jobId]);
    expect(jobs[0]?.secret).not.toBe(lost.secret);
    expect(pending).toBe(true);
  });

  it("reparte con un máximo por workspace y en total", async () => {
    const teams = await Promise.all([newTeam(), newTeam(), newTeam()]);
    for (const team of teams) {
      for (let i = 0; i < 3; i += 1) {
        // oxlint-disable-next-line no-await-in-loop -- en orden, para saber cuál va antes
        await request(team, await connected(team));
      }
    }
    await vi.waitFor(() => expect(processes).toHaveLength(MAX_RUNNING_JOBS));
    const states = await Promise.all(teams.map(jobsOf));
    const running = states.map((jobs) => jobs.filter((job) => job["state"] === "running").length);
    expect(running).toStrictEqual([
      MAX_RUNNING_JOBS_PER_WORKSPACE,
      MAX_RUNNING_JOBS - MAX_RUNNING_JOBS_PER_WORKSPACE,
      0,
    ]);
    // Dos repartos a la vez no se pasan.
    const extra = await Promise.all([leaseJobs(database.db), leaseJobs(database.db)]);
    expect(extra.flatMap(({ jobs }) => jobs)).toStrictEqual([]);
    // Al acabar uno, entra el siguiente.
    const [first] = processes;
    await work(first!, "claim");
    await work(first!, "failure", { code: "internal" });
    first!.end();
    await launched(MAX_RUNNING_JOBS + 1);
  });
});

const NEWER = "d".repeat(40);

/** El trabajo de un proyecto y cuántos segundos le quedan de espera. */
async function jobRow(projectId: string) {
  const [row] = await database.asOwner((owner) =>
    owner
      .select({
        state: analysisJob.state,
        again: analysisJob.again,
        error: analysisJob.error,
        wait: sql<number>`extract(epoch from ${analysisJob.runAfter} - now())::float`,
      })
      .from(analysisJob)
      .where(eq(analysisJob.projectId, projectId)),
  );
  return row;
}

const note = ({ workspaceId }: Team, projectId: string, commit: string) =>
  noteCommit(database.db, { workspaceId, projectId }, commit);

const hashOf = (i: number) => i.toString(16).padStart(64, "0");

const PAUSE = AUTO_ANALYSIS_PAUSE_MINUTES * 60;

describe("código nuevo en GitHub (ADR-057)", () => {
  it("el primer análisis no espera", async () => {
    const team = await newTeam();
    const first = await connected(team);
    expect(await note(team, first, COMMIT)).toBe(true);
    expect((await jobRow(first))?.wait).toBeLessThanOrEqual(0);
  });

  it("los siguientes descansan, y solo si el commit es otro", async () => {
    const { team: other, projectId } = await analyzed();
    expect(await note(other, projectId, COMMIT)).toBe(false);
    expect(await jobRow(projectId)).toMatchObject({ state: "done" });
    expect(await note(other, projectId, NEWER)).toBe(true);
    const waiting = await jobRow(projectId);
    const [seen] = await jobsOf(other);
    expect(Date.parse(String(seen?.["startsAt"]))).toBeGreaterThan(Date.now());
    expect(waiting?.state).toBe("queued");
    expect(waiting?.wait).toBeGreaterThan(PAUSE - 60);
    expect(waiting?.wait).toBeLessThanOrEqual(PAUSE);
    // Otro cambio durante la espera no añade nada ni la alarga.
    expect(await note(other, projectId, "e".repeat(40))).toBe(false);
  });

  it("pedirlo a mano se salta el descanso", async () => {
    const { team, projectId } = await analyzed();
    await note(team, projectId, NEWER);
    expect((await request(team, projectId)).statusCode).toBe(202);
    await launched(2);
  });

  it("un cambio durante el análisis lo repite al terminar", async () => {
    const { team, projectId, process } = await newRun();
    await work(process, "claim");
    expect(await note(team, projectId, COMMIT)).toBe(false);
    expect(await note(team, projectId, NEWER)).toBe(true);
    expect((await work(process, "result", EXAMPLE)).statusCode).toBe(204);
    const row = await jobRow(projectId);
    expect(row).toMatchObject({ state: "queued", again: false });
    expect(row?.wait).toBeGreaterThan(PAUSE - 60);
    const saved = await database.asOwner((owner) =>
      owner.$count(analysisRun, eq(analysisRun.projectId, projectId)),
    );
    expect(saved).toBe(1);
  });

  it("también si ese análisis falla", async () => {
    const { team, projectId, process } = await newRun();
    await work(process, "claim");
    await note(team, projectId, NEWER);
    await work(process, "failure", { code: "too_large" });
    expect(await jobRow(projectId)).toMatchObject({ state: "queued", again: false, error: null });
  });

  it("un cambio antes de que el proceso empiece ya va incluido", async () => {
    const { team, projectId, process } = await newRun();
    expect(await note(team, projectId, COMMIT)).toBe(true);
    await work(process, "claim");
    await work(process, "result", EXAMPLE);
    expect(await jobRow(projectId)).toMatchObject({ state: "done" });
  });

  it("no repite sin fin un commit que falla, salvo si falló GitHub", async () => {
    const { team, projectId, process } = await newRun();
    await work(process, "claim");
    await work(process, "failure", { code: "too_large" });
    expect(await note(team, projectId, COMMIT)).toBe(false);

    const other = await newRun();
    await database.asOwner((owner) =>
      owner.update(analysisJob).set({ attempts: 3 }).where(eq(analysisJob.id, other.process.jobId)),
    );
    await work(other.process, "claim");
    await work(other.process, "failure", { code: "github" });
    expect(await jobRow(other.projectId)).toMatchObject({ state: "failed", error: "github" });
    expect(await note(other.team, other.projectId, COMMIT)).toBe(true);
  });

  it("no hace nada con un proyecto sin repositorio o de otro workspace", async () => {
    const team = await newTeam();
    const { id } = await createProject(database.db, team.workspaceId, "sin repositorio");
    expect(await note(team, id, COMMIT)).toBe(false);
    expect(await note(team, await connected(await newTeam()), COMMIT)).toBe(false);
  });

  it.each([
    ["el más antiguo", undefined, 0],
    ["el más antiguo que no cambió nada, si lo hay (ADR-066)", 5, 5],
  ])(
    `con ${MAX_ANALYSES_PER_PROJECT} mapas, el nuevo sustituye a: %s`,
    async (_name, still, gone) => {
      const { team, projectId, process } = await newRun();
      const filler = Array.from({ length: MAX_ANALYSES_PER_PROJECT }, (_, i) => ({
        workspaceId: team.workspaceId,
        projectId,
        schemaVersion: "0.4.0",
        graph: { nodes: [], edges: [], findings: [] },
        sizeBytes: 2,
        sha256: hashOf(i),
        // Los primeros no lo saben: son de antes de guardarlo.
        ...(i < 3 ? {} : { ...NO_CHANGES, nodesAdded: i === still ? 0 : 1 }),
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      }));
      const { projectId: untouched } = await analyzed();
      await database.asOwner((owner) => owner.insert(analysisRun).values(filler));
      await work(process, "claim");
      expect((await work(process, "result", EXAMPLE)).statusCode).toBe(204);
      const kept = await database.asOwner((owner) =>
        owner
          .select({ sha256: analysisRun.sha256 })
          .from(analysisRun)
          .where(eq(analysisRun.projectId, projectId)),
      );
      const hashes = new Set(kept.map((row) => row.sha256));
      expect(hashes.size).toBe(MAX_ANALYSES_PER_PROJECT);
      expect(filler.filter((row) => !hashes.has(row.sha256))).toEqual([filler[gone]]);
      const others = await database.asOwner((owner) =>
        owner.$count(analysisRun, eq(analysisRun.projectId, untouched)),
      );
      expect(others).toBe(1);
    },
  );
});

it("sin configurar, lo dice y no se puede pedir", async () => {
  const team = await newTeam();
  const projectId = await connected(team);
  await app.close();
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    login: { webOrigin: WEB },
  });
  const list = await call(team.owner, "GET", `${team.workspaceId}/jobs`);
  expect(list.json()).toStrictEqual({ enabled: false, items: [] });
  expect((await request(team, projectId)).statusCode).toBe(404);
});

function askKey(jobId: string, token = IDENTITY) {
  return app.inject({
    method: "POST",
    url: `/v1/jobs/${jobId}/key`,
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("la clave de un contenedor de la nube (ADR-058, P4)", () => {
  it("la recibe con su identidad y sirve para hacer el trabajo", async () => {
    const team = await newTeam();
    await request(team, await connected(team));
    const { jobId, secret: unused, end } = await launched();
    const issued = await askKey(jobId);
    expect(issued.statusCode).toBe(200);
    expect(issued.headers["cache-control"]).toBe("no-store");
    const { secret } = issued.json() as { secret: string };
    expect((await work({ jobId, secret: unused }, "claim")).statusCode).toBe(404);
    // En la nube, el lanzamiento acaba enseguida y el trabajo sigue.
    end("launched");
    expect((await work({ jobId, secret }, "claim")).statusCode).toBe(200);
    // Ya empezado, nadie más la recibe.
    expect((await askKey(jobId)).statusCode).toBe(404);
    expect((await work({ jobId, secret }, "result", EXAMPLE)).statusCode).toBe(204);
    expect(await jobsOf(team)).toMatchObject([{ state: "done", error: null }]);
  });

  it("sin la identidad, 401; sin un trabajo esperando, 404", async () => {
    const team = await newTeam();
    await request(team, await connected(team));
    const { jobId } = await launched();
    expect((await askKey(jobId, "otra.identidad")).statusCode).toBe(401);
    const none = await app.inject({ method: "POST", url: `/v1/jobs/${jobId}/key` });
    expect(none.statusCode).toBe(401);
    expect((await askKey(crypto.randomUUID())).statusCode).toBe(404);
  });
});
