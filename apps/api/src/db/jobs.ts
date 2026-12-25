import { and, asc, count, desc, eq, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { DomainError } from "../domain/errors.ts";
import type { IngestedGraph } from "../domain/ingest.ts";
import {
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

/**
 * Pone en cola el análisis de un proyecto con repositorio. Si ya hay uno en curso, no hace nada: ese
 * leerá el último commit o ya lo está leyendo.
 */
export async function enqueueJob(tx: Db, workspaceId: string, projectId: string): Promise<void> {
  const [found] = await tx
    .select({ id: project.id })
    .from(project)
    .innerJoin(
      githubRepository,
      and(
        eq(githubRepository.workspaceId, project.workspaceId),
        eq(githubRepository.projectId, project.id),
      ),
    )
    .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
    .for("update", { of: project });
  if (found === undefined) throw new DomainError("not_found");
  const own = and(eq(analysisJob.workspaceId, workspaceId), eq(analysisJob.projectId, projectId));
  const [current] = await tx.select({ state: analysisJob.state }).from(analysisJob).where(own);
  if (current !== undefined && ACTIVE.has(current.state)) return;
  await tx.delete(analysisJob).where(own);
  await tx.insert(analysisJob).values({ workspaceId, projectId });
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
        finishedAt: analysisJob.finishedAt,
      })
      .from(analysisJob)
      .where(eq(analysisJob.workspaceId, workspaceId))
      .orderBy(asc(analysisJob.createdAt)),
  );
  return rows.map(({ createdAt, finishedAt, ...rest }) =>
    Object.assign(rest, {
      createdAt: createdAt.toISOString(),
      finishedAt: finishedAt?.toISOString() ?? null,
    }),
  );
}

const later = (seconds: number) => sql`now() + make_interval(secs => ${seconds})`;

/** Cómo queda un trabajo que falla: otra vez en cola, o fallido si ya no quedan intentos. */
function afterFailure(attempts: number, error: JobError, retry: boolean) {
  return retry && attempts < MAX_JOB_ATTEMPTS
    ? { ...stopped, state: "queued" as const, runAfter: later(JOB_RETRY_SECONDS * attempts) }
    : { ...finished, state: "failed" as const, error };
}

/** Los trabajos cuyo proceso no ha dado señales a tiempo: por ejemplo, si se apagó el ordenador. */
async function recoverLost(tx: Db): Promise<void> {
  const lost = await tx
    .select({ id: analysisJob.id, attempts: analysisJob.attempts })
    .from(analysisJob)
    .where(and(eq(analysisJob.state, "running"), lte(analysisJob.leaseUntil, sql`now()`)));
  for (const { id, attempts } of lost) {
    // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
    await tx
      .update(analysisJob)
      .set(afterFailure(attempts, "timeout", true))
      .where(and(eq(analysisJob.id, id), eq(analysisJob.state, "running")));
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

/** Entrega el trabajo a su proceso, una sola vez. */
export async function claimJob(db: Db, key: JobKey): Promise<JobTarget | undefined> {
  const held = await findHeld(db, key);
  if (held === undefined) return undefined;
  const { workspaceId, projectId } = held;
  return withScope(db, { workspaceId }, async (tx) => {
    const claimed = await tx
      .update(analysisJob)
      .set({ claimedAt: sql`now()` })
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

/**
 * Apunta el commit que se va a analizar. Si el último mapa ya es de ese commit y de esta versión del
 * contrato, termina el trabajo y devuelve `false`: no hay nada que analizar.
 */
export async function startCommit(
  db: Db,
  target: JobTarget,
  commitSha: string,
  schemaVersion: string,
): Promise<boolean> {
  const { workspaceId, projectId } = target;
  return withScope(db, { workspaceId }, async (tx) => {
    const [last] = await tx
      .select({ commitSha: analysisRun.commitSha, schemaVersion: analysisRun.schemaVersion })
      .from(analysisRun)
      .where(and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId)))
      .orderBy(desc(analysisRun.createdAt), desc(analysisRun.id))
      .limit(1);
    const same = last?.commitSha === commitSha && last.schemaVersion === schemaVersion;
    const updated = await tx
      .update(analysisJob)
      .set(same ? { ...finished, state: "done", unchanged: true } : { commitSha })
      .where(heldBy(target))
      .returning({ id: analysisJob.id });
    return !same && updated.length > 0;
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
    const done = await tx
      .update(analysisJob)
      .set({ ...finished, state: "done" })
      .where(heldBy(key))
      .returning({ id: analysisJob.id });
    // Deshace también el análisis.
    if (done.length === 0) throw new DomainError("not_found");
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
  const updated = await withScope(db, { workspaceId: held.workspaceId }, (tx) =>
    tx
      .update(analysisJob)
      .set(afterFailure(held.attempts, error, retry))
      .where(heldBy(key))
      .returning({ id: analysisJob.id }),
  );
  return updated.length > 0;
}
