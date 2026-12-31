import { sameAnalyzer } from "@infra-map/graph-schema/compare";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { DomainError } from "../domain/errors.ts";
import type { IngestedGraph } from "../domain/ingest.ts";
import {
  AUTO_ANALYSIS_PAUSE_MINUTES,
  JOB_LEASE_MINUTES,
  JOB_RETRY_SECONDS,
  MAX_JOB_ATTEMPTS,
  MAX_RUNNING_JOBS,
  MAX_RUNNING_JOBS_PER_WORKSPACE,
} from "../domain/limits.ts";
import { insertAnalysis } from "./analyses.ts";
import type { Db } from "./database.ts";
import {
  analysisJob,
  analysisRun,
  githubRepository,
  type JobError,
  type JobState,
  project,
} from "./schema.ts";
import { withScope } from "./scope.ts";

// Cola de análisis (ADR-050 y ADR-056). Orden de bloqueo en toda transacción: primero el proyecto y
// después su trabajo, como al borrar un proyecto; al revés podrían esperarse la una a la otra.

export interface JobView {
  readonly projectId: string;
  readonly state: JobState;
  readonly error: JobError | null;
  readonly unchanged: boolean;
  readonly createdAt: string;
  /** En cola, cuándo puede empezar (el descanso de K3 o la espera de un reintento). */
  readonly startsAt: string | null;
  readonly finishedAt: string | null;
}

/** Un trabajo que hay que lanzar, con la clave de un solo uso de su proceso. */
export interface LeasedJob {
  readonly jobId: string;
  readonly secret: string;
}

/** Quién dice ser un proceso: su trabajo y el hash de su clave. */
export interface JobKey {
  readonly jobId: string;
  readonly secretHash: string;
}

/** El repositorio que tiene que leer un trabajo. */
export interface JobTarget extends JobKey {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly githubId: number;
  readonly installationId: number;
}

const ACTIVE: ReadonlySet<JobState> = new Set(["queued", "running"]);

/** El trabajo mientras lo corre el proceso que tiene esa clave. */
const heldBy = ({ jobId, secretHash }: JobKey) =>
  and(
    eq(analysisJob.id, jobId),
    eq(analysisJob.secretHash, secretHash),
    eq(analysisJob.state, "running"),
  );

/** Lo que vale para cualquier trabajo que deja de correr. */
const stopped = { secretHash: null, leaseUntil: null, claimedAt: null, commitSha: null } as const;
const finished = { ...stopped, finishedAt: sql`now()` } as const;

const later = (seconds: number) => sql`now() + make_interval(secs => ${seconds})`;
const PAUSE_SECONDS = AUTO_ANALYSIS_PAUSE_MINUTES * 60;

/**
 * El repositorio y el último trabajo de un proyecto, con el proyecto bloqueado. Nada si no tiene o si
 * en GitHub nos lo quitaron.
 */
async function lockQueue(tx: Db, workspaceId: string, projectId: string) {
  const [repo] = await tx
    .select({ seenCommitSha: githubRepository.seenCommitSha, access: githubRepository.access })
    .from(project)
    .innerJoin(
      githubRepository,
      and(
        eq(githubRepository.workspaceId, project.workspaceId),
        eq(githubRepository.projectId, project.id),
      ),
    )
    .where(
      and(
        eq(project.workspaceId, workspaceId),
        eq(project.id, projectId),
        ne(githubRepository.access, "removed"),
      ),
    )
    .for("update", { of: project });
  if (repo === undefined) return undefined;
  const own = and(eq(analysisJob.workspaceId, workspaceId), eq(analysisJob.projectId, projectId));
  const [current] = await tx
    .select({
      state: analysisJob.state,
      error: analysisJob.error,
      finishedAt: analysisJob.finishedAt,
    })
    .from(analysisJob)
    .where(own);
  return { repo, own, current };
}

/**
 * Pone en cola el análisis que pide una persona, sin esperar al descanso. Si ya corre uno, no hace
 * nada: ese leerá el último commit o ya lo está leyendo.
 */
export async function enqueueJob(tx: Db, workspaceId: string, projectId: string): Promise<void> {
  const queue = await lockQueue(tx, workspaceId, projectId);
  if (queue === undefined) throw new DomainError("not_found");
  const { own, current } = queue;
  if (current !== undefined && ACTIVE.has(current.state)) {
    await tx
      .update(analysisJob)
      .set({ runAfter: sql`now()` })
      .where(and(own, eq(analysisJob.state, "queued")));
    return;
  }
  await tx.delete(analysisJob).where(own);
  await tx.insert(analysisJob).values({ workspaceId, projectId });
}

/** Un repositorio conectado, para preguntar a GitHub por su último commit. */
export interface WatchedRepository {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly githubId: number;
  readonly installationId: number;
}

/** Por qué repositorios preguntar: todos, uno de GitHub o los de una instalación de la app. */
export interface WatchFilter {
  readonly githubId?: number | undefined;
  readonly installationId?: number | undefined;
}

/** Los repositorios conectados de todos los workspaces, sin los que nos quitaron. */
export function listWatched(
  db: Db,
  { githubId, installationId }: WatchFilter = {},
): Promise<WatchedRepository[]> {
  return withScope(db, { queue: true }, (tx) =>
    tx
      .select({
        workspaceId: githubRepository.workspaceId,
        projectId: githubRepository.projectId,
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
      })
      .from(githubRepository)
      .where(
        and(
          ne(githubRepository.access, "removed"),
          githubId === undefined ? undefined : eq(githubRepository.githubId, githubId),
          installationId === undefined
            ? undefined
            : eq(githubRepository.installationId, installationId),
        ),
      )
      .orderBy(asc(githubRepository.id)),
  );
}

/**
 * GitHub ya no da permiso para leer un repositorio (ADR-057, K5). El mapa se conserva; lo que esperaba
 * en la cola termina.
 */
export function noteLostAccess(
  db: Db,
  { workspaceId, projectId, installationId }: Omit<WatchedRepository, "githubId">,
  access: "suspended" | "removed",
): Promise<void> {
  return withScope(db, { workspaceId }, async (tx) => {
    const changed = await tx
      .update(githubRepository)
      .set({ access })
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
          // Si lo conectaron otra vez mientras se preguntaba, la respuesta era sobre lo anterior.
          eq(githubRepository.installationId, installationId),
          ne(githubRepository.access, "removed"),
        ),
      )
      .returning({ id: githubRepository.id });
    if (changed.length === 0) return;
    await tx
      .update(analysisJob)
      .set({ ...finished, state: "failed", error: "no_access" })
      .where(
        and(
          eq(analysisJob.workspaceId, workspaceId),
          eq(analysisJob.projectId, projectId),
          eq(analysisJob.state, "queued"),
        ),
      );
  });
}

/**
 * GitHub dice que el último commit es `commitSha` (ADR-057, K3). Si no se ha intentado ya, deja pedido
 * su análisis tras el descanso; si hay uno corriendo, para cuando termine. Devuelve si hay algo nuevo
 * en la cola.
 */
export function noteCommit(
  db: Db,
  { workspaceId, projectId }: Pick<WatchedRepository, "workspaceId" | "projectId">,
  commitSha: string,
): Promise<boolean> {
  return withScope(db, { workspaceId }, async (tx) => {
    const queue = await lockQueue(tx, workspaceId, projectId);
    // Lo desconectaron mientras se preguntaba.
    if (queue === undefined) return false;
    const { repo, own, current } = queue;
    if (repo.access === "suspended") {
      await tx
        .update(githubRepository)
        .set({ access: "ok" })
        .where(
          and(
            eq(githubRepository.workspaceId, workspaceId),
            eq(githubRepository.projectId, projectId),
          ),
        );
    }
    // Al recuperar el permiso se repite lo que falló por no tenerlo, aunque el código sea el mismo.
    if (repo.seenCommitSha === commitSha && current?.error !== "no_access") return false;
    // El que espera leerá el último commit cuando empiece.
    if (current?.state === "queued") return false;
    if (current?.state === "running") {
      const marked = await tx
        .update(analysisJob)
        .set({ again: true })
        .where(and(own, eq(analysisJob.state, "running")))
        .returning({ id: analysisJob.id });
      // Si terminó justo ahora, lo recoge el próximo repaso.
      return marked.length > 0;
    }
    await tx.delete(analysisJob).where(own);
    const finishedAt = current?.finishedAt?.toISOString();
    await tx.insert(analysisJob).values({
      workspaceId,
      projectId,
      ...(finishedAt === undefined
        ? {}
        : {
            runAfter: sql`greatest(now(), ${finishedAt}::timestamptz + make_interval(secs => ${PAUSE_SECONDS}))`,
          }),
    });
    return true;
  });
}

export function requestAnalysis(db: Db, workspaceId: string, projectId: string): Promise<void> {
  return withScope(db, { workspaceId }, (tx) => enqueueJob(tx, workspaceId, projectId));
}

/** El último trabajo de cada proyecto. */
export async function listJobs(db: Db, workspaceId: string): Promise<JobView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        projectId: analysisJob.projectId,
        state: analysisJob.state,
        error: analysisJob.error,
        unchanged: analysisJob.unchanged,
        createdAt: analysisJob.createdAt,
        runAfter: analysisJob.runAfter,
        finishedAt: analysisJob.finishedAt,
      })
      .from(analysisJob)
      .where(eq(analysisJob.workspaceId, workspaceId))
      .orderBy(asc(analysisJob.createdAt)),
  );
  return rows.map(({ createdAt, runAfter, finishedAt, ...rest }) =>
    Object.assign(rest, {
      createdAt: createdAt.toISOString(),
      startsAt: rest.state === "queued" ? runAfter.toISOString() : null,
      finishedAt: finishedAt?.toISOString() ?? null,
    }),
  );
}

/** Cómo queda un trabajo que falla: otra vez en cola, o fallido si ya no quedan intentos. */
function afterFailure(attempts: number, error: JobError, retry: boolean) {
  return retry && attempts < MAX_JOB_ATTEMPTS
    ? // Al repetirse lee el último commit: no hace falta otro después.
      {
        ...stopped,
        again: false,
        state: "queued" as const,
        runAfter: later(JOB_RETRY_SECONDS * attempts),
      }
    : { ...finished, state: "failed" as const, error };
}

/**
 * Cambia trabajos que dejan de correr. Los que recibieron código nuevo mientras tanto vuelven a la
 * cola, tras el descanso. Devuelve si había alguno.
 */
async function settle(
  tx: Db,
  where: SQL | undefined,
  next: ReturnType<typeof afterFailure> | (typeof finished & { state: "done"; unchanged?: true }),
): Promise<boolean> {
  const rows = await tx
    .update(analysisJob)
    .set(next)
    .where(where)
    .returning({ id: analysisJob.id, again: analysisJob.again });
  const repeat = rows.filter((row) => row.again).map((row) => row.id);
  if (repeat.length > 0) {
    await tx
      .update(analysisJob)
      .set({
        state: "queued",
        again: false,
        attempts: 0,
        error: null,
        unchanged: false,
        finishedAt: null,
        createdAt: sql`now()`,
        runAfter: later(PAUSE_SECONDS),
      })
      .where(inArray(analysisJob.id, repeat));
  }
  return rows.length > 0;
}

/** Apunta el commit que se intenta, solo mientras el trabajo sea de ese proceso. */
function setSeen(
  tx: Db,
  { workspaceId, projectId }: { workspaceId: string; projectId: string },
  key: JobKey,
  commitSha: string | null,
) {
  return tx
    .update(githubRepository)
    .set({ seenCommitSha: commitSha })
    .where(
      and(
        eq(githubRepository.workspaceId, workspaceId),
        eq(githubRepository.projectId, projectId),
        exists(tx.select({ id: analysisJob.id }).from(analysisJob).where(heldBy(key))),
      ),
    );
}

/** Los trabajos cuyo proceso no ha dado señales a tiempo: por ejemplo, si se apagó el ordenador. */
async function recoverLost(tx: Db): Promise<void> {
  const lost = await tx
    .select({ id: analysisJob.id, attempts: analysisJob.attempts })
    .from(analysisJob)
    .where(and(eq(analysisJob.state, "running"), lte(analysisJob.leaseUntil, sql`now()`)));
  for (const { id, attempts } of lost) {
    // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
    await settle(
      tx,
      and(eq(analysisJob.id, id), eq(analysisJob.state, "running")),
      afterFailure(attempts, "timeout", true),
    );
  }
}

/**
 * Reparte los trabajos que caben en los límites, del más antiguo al más nuevo, y dice si queda alguno
 * sin terminar. Un cerrojo de Postgres evita que dos repartos a la vez se pasen del límite.
 */
export async function leaseJobs(db: Db): Promise<{ jobs: LeasedJob[]; pending: boolean }> {
  return withScope(db, { queue: true }, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('analysis_job'))`);
    await recoverLost(tx);
    const running = await tx
      .select({ workspaceId: analysisJob.workspaceId, value: count() })
      .from(analysisJob)
      .where(eq(analysisJob.state, "running"))
      .groupBy(analysisJob.workspaceId);
    const byWorkspace = new Map(running.map((row) => [row.workspaceId, row.value]));
    let free = MAX_RUNNING_JOBS - running.reduce((sum, row) => sum + row.value, 0);
    const full = running
      .filter((row) => row.value >= MAX_RUNNING_JOBS_PER_WORKSPACE)
      .map((row) => row.workspaceId);
    const waiting = await tx
      .select({ id: analysisJob.id, workspaceId: analysisJob.workspaceId })
      .from(analysisJob)
      .where(
        and(
          eq(analysisJob.state, "queued"),
          lte(analysisJob.runAfter, sql`now()`),
          full.length === 0 ? undefined : notInArray(analysisJob.workspaceId, full),
        ),
      )
      .orderBy(asc(analysisJob.createdAt))
      .limit(200);

    const jobs: LeasedJob[] = [];
    for (const { id, workspaceId } of waiting) {
      if (free <= 0) break;
      const inUse = byWorkspace.get(workspaceId) ?? 0;
      if (inUse >= MAX_RUNNING_JOBS_PER_WORKSPACE) continue;
      const secret = randomSecret();
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      const leased = await tx
        .update(analysisJob)
        .set({
          state: "running",
          attempts: sql`${analysisJob.attempts} + 1`,
          secretHash: sha256Hex(secret),
          leaseUntil: sql`now() + make_interval(mins => ${JOB_LEASE_MINUTES})`,
        })
        .where(and(eq(analysisJob.id, id), eq(analysisJob.state, "queued")))
        .returning({ id: analysisJob.id });
      // Lo pudieron borrar mientras tanto.
      if (leased.length === 0) continue;
      jobs.push({ jobId: id, secret });
      byWorkspace.set(workspaceId, inUse + 1);
      free -= 1;
    }
    const active = await tx.$count(analysisJob, inArray(analysisJob.state, ["queued", "running"]));
    return { jobs, pending: active > 0 };
  });
}

/**
 * Cuándo hay que volver a mirar la cola: al acabar una espera o al vencer el plazo de un trabajo. Los que
 * ya podrían empezar esperan sitio, y ese lo avisa el que termina.
 */
export async function nextDispatch(db: Db): Promise<Date | undefined> {
  const next = sql<Date | null>`min(case
    when ${analysisJob.state} = 'running' then ${analysisJob.leaseUntil}
    when ${analysisJob.runAfter} > now() then ${analysisJob.runAfter}
  end)`.mapWith(analysisJob.runAfter);
  const [row] = await withScope(db, { queue: true }, (tx) =>
    tx
      .select({ next })
      .from(analysisJob)
      .where(inArray(analysisJob.state, ["queued", "running"])),
  );
  return row?.next ?? undefined;
}

/** El workspace y el proyecto de quien trae la clave, que es lo único que conoce. */
async function findHeld(db: Db, key: JobKey) {
  const [row] = await withScope(db, { secretHash: key.secretHash }, (tx) =>
    tx
      .select({
        workspaceId: analysisJob.workspaceId,
        projectId: analysisJob.projectId,
        attempts: analysisJob.attempts,
        commitSha: analysisJob.commitSha,
      })
      .from(analysisJob)
      .where(heldBy(key)),
  );
  return row;
}

/**
 * Da al contenedor de un trabajo su clave (ADR-058, P4), en lugar de la que creó el reparto, que no
 * llega a salir de la API. Solo mientras nadie lo haya empezado; después, `undefined`.
 */
export async function issueJobKey(db: Db, jobId: string): Promise<string | undefined> {
  const secret = randomSecret();
  const issued = await withScope(db, { queue: true }, (tx) =>
    tx
      .update(analysisJob)
      .set({ secretHash: sha256Hex(secret) })
      .where(
        and(
          eq(analysisJob.id, jobId),
          eq(analysisJob.state, "running"),
          isNull(analysisJob.claimedAt),
        ),
      )
      .returning({ id: analysisJob.id }),
  );
  return issued.length === 0 ? undefined : secret;
}

/** Entrega el trabajo a su proceso, una sola vez. */
export async function claimJob(db: Db, key: JobKey): Promise<JobTarget | undefined> {
  const held = await findHeld(db, key);
  if (held === undefined) return undefined;
  const { workspaceId, projectId } = held;
  return withScope(db, { workspaceId }, async (tx) => {
    const claimed = await tx
      .update(analysisJob)
      // El commit se pregunta después de esto: lo que llegó antes ya queda dentro.
      .set({ claimedAt: sql`now()`, again: false })
      .where(and(heldBy(key), isNull(analysisJob.claimedAt)))
      .returning({ id: analysisJob.id });
    if (claimed.length === 0) return undefined;
    const [repo] = await tx
      .select({
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
      })
      .from(githubRepository)
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
        ),
      );
    return repo === undefined ? undefined : { ...key, workspaceId, projectId, ...repo };
  });
}

/** Con qué va a analizar el proceso. */
export interface AnalyzerVersions {
  readonly schemaVersion: string;
  /** No la dice un proceso de antes de la ADR-070. */
  readonly analyzerVersion?: string | undefined;
}

/**
 * Apunta el commit que se va a analizar. Si el último mapa ya es de ese commit, de esta versión del contrato y de
 * este mismo analizador, termina el trabajo y devuelve `false`: saldría lo mismo. Si no se sabe con qué analizador se
 * hizo, se repite (ADR-070).
 */
export async function startCommit(
  db: Db,
  target: JobTarget,
  commitSha: string,
  { schemaVersion, analyzerVersion }: AnalyzerVersions,
): Promise<boolean> {
  const { workspaceId, projectId } = target;
  return withScope(db, { workspaceId }, async (tx) => {
    const [last] = await tx
      .select({
        commitSha: analysisRun.commitSha,
        schemaVersion: analysisRun.schemaVersion,
        analyzerVersion: analysisRun.analyzerVersion,
      })
      .from(analysisRun)
      .where(and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId)))
      .orderBy(desc(analysisRun.createdAt), desc(analysisRun.id))
      .limit(1);
    const same =
      last?.commitSha === commitSha &&
      last.schemaVersion === schemaVersion &&
      sameAnalyzer(last.analyzerVersion ?? undefined, analyzerVersion) === true;
    // Antes que el trabajo: desconectar bloquea en ese orden.
    await setSeen(tx, target, target, commitSha);
    if (same) {
      await settle(tx, heldBy(target), { ...finished, state: "done", unchanged: true });
      return false;
    }
    const updated = await tx
      .update(analysisJob)
      .set({ commitSha })
      .where(heldBy(target))
      .returning({ id: analysisJob.id });
    return updated.length > 0;
  });
}

/**
 * Guarda el mapa y termina el trabajo, las dos cosas o ninguna. `not_found` si el trabajo ya no es de
 * ese proceso: lo cancelaron, se dio por perdido o ya terminó.
 */
export async function completeJob(db: Db, key: JobKey, graph: IngestedGraph): Promise<void> {
  const held = await findHeld(db, key);
  if (held === undefined || held.commitSha === null) throw new DomainError("not_found");
  const { workspaceId, projectId, commitSha } = held;
  await withScope(db, { workspaceId }, async (tx) => {
    await insertAnalysis(tx, workspaceId, projectId, graph, commitSha);
    const done = await settle(tx, heldBy(key), { ...finished, state: "done" });
    // Deshace también el análisis.
    if (!done) throw new DomainError("not_found");
  });
}

/** Apunta un fallo. Con `retry`, vuelve a la cola mientras queden intentos. */
export async function failJob(
  db: Db,
  key: JobKey,
  error: JobError,
  { retry }: { retry: boolean },
): Promise<boolean> {
  const held = await findHeld(db, key);
  if (held === undefined) return false;
  const next = afterFailure(held.attempts, error, retry);
  return withScope(db, { workspaceId: held.workspaceId }, async (tx) => {
    // El código no tiene la culpa: el próximo repaso lo intenta otra vez.
    if (error === "github" && next.state === "failed") await setSeen(tx, held, key, null);
    return settle(tx, heldBy(key), next);
  });
}
