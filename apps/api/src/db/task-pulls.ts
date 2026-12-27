import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import type { InstalledRepository } from "../github/installation.ts";
import type { Db } from "./database.ts";
import { readTask, sameTask, type TaskKey, type TaskView } from "./project-tasks.ts";
import { CLOSED_TASK_STATES, githubRepository, projectTask, type TaskPullState } from "./schema.ts";
import { withScope } from "./scope.ts";

// El cambio de GitHub que resuelve una tarea (ADR-064). La tarea guarda su número: da igual si lo propuso
// Infra Map o lo escribió alguien.

/** Un cambio empezado pone la tarea en curso; uno aceptado, por comprobar. Solo una persona la cierra. */
const nextState = (pull: TaskPullState) =>
  pull === "closed"
    ? projectTask.state
    : sql`case when ${projectTask.state} in ${pull === "merged" ? ["pending", "doing"] : ["pending"]}
        then ${pull === "merged" ? "review" : "doing"} else ${projectTask.state} end`;

const linked = (pull: { githubId: number; number: number; state: TaskPullState }) => ({
  pullRepositoryId: pull.githubId,
  pullNumber: pull.number,
  pullState: pull.state,
  pullCheckedAt: sql`now()`,
  state: nextState(pull.state),
  updatedAt: sql`now()`,
});

/** La tarea existe en ese proyecto. */
export async function assertTask(tx: Db, key: TaskKey): Promise<void> {
  const [task] = await tx.select({ id: projectTask.id }).from(projectTask).where(sameTask(key));
  if (task === undefined) throw new DomainError("not_found");
}

/**
 * Enlaza un cambio recién propuesto con la tarea de la que salió, si aún existe. El arreglo de un aviso se
 * enlaza con la tarea sin cerrar de ese aviso.
 */
export async function linkNewPull(
  tx: Db,
  { workspaceId, projectId }: { readonly workspaceId: string; readonly projectId: string },
  origin: { readonly taskId: string } | { readonly ruleId: string },
  number: number,
): Promise<void> {
  const [repo] = await tx
    .select({ githubId: githubRepository.githubId })
    .from(githubRepository)
    .where(
      and(eq(githubRepository.workspaceId, workspaceId), eq(githubRepository.projectId, projectId)),
    );
  if (repo === undefined) return;
  await tx
    .update(projectTask)
    .set(linked({ githubId: repo.githubId, number, state: "open" }))
    .where(
      "taskId" in origin
        ? sameTask({ workspaceId, projectId, taskId: origin.taskId })
        : and(
            eq(projectTask.workspaceId, workspaceId),
            eq(projectTask.projectId, projectId),
            eq(projectTask.ruleId, origin.ruleId),
            notInArray(projectTask.state, [...CLOSED_TASK_STATES]),
          ),
    );
}

/** El repositorio del proyecto, si la app de cambios puede preguntar por él, y la tarea. */
export function findLinkable(db: Db, key: TaskKey): Promise<InstalledRepository> {
  return withScope(db, { workspaceId: key.workspaceId }, async (tx) => {
    await assertTask(tx, key);
    const repo = await readableRepository(tx, key);
    if (repo === undefined) throw new DomainError("editing_disabled");
    return repo;
  });
}

async function readableRepository(
  tx: Db,
  { workspaceId, projectId }: { readonly workspaceId: string; readonly projectId: string },
): Promise<InstalledRepository | undefined> {
  const [repo] = await tx
    .select({
      githubId: githubRepository.githubId,
      installationId: githubRepository.editorInstallationId,
    })
    .from(githubRepository)
    .where(
      and(
        eq(githubRepository.workspaceId, workspaceId),
        eq(githubRepository.projectId, projectId),
        eq(githubRepository.access, "ok"),
      ),
    );
  return repo === undefined || repo.installationId === null
    ? undefined
    : { githubId: repo.githubId, installationId: repo.installationId };
}

export function linkPull(
  db: Db,
  key: TaskKey,
  pull: { readonly githubId: number; readonly number: number; readonly state: TaskPullState },
): Promise<TaskView> {
  return withScope(db, { workspaceId: key.workspaceId }, async (tx) => {
    await tx.update(projectTask).set(linked(pull)).where(sameTask(key));
    return readTask(tx, key);
  });
}

/**
 * Quita el enlace. En GitHub no cambia nada. Sin cambio no hay nada en curso ni por comprobar: la tarea
 * vuelve a estar pendiente, salvo que ya esté cerrada.
 */
export function unlinkPull(db: Db, key: TaskKey): Promise<TaskView> {
  return withScope(db, { workspaceId: key.workspaceId }, async (tx) => {
    await tx
      .update(projectTask)
      .set({
        pullRepositoryId: null,
        pullNumber: null,
        pullState: null,
        pullCheckedAt: null,
        state: sql`case when ${projectTask.state} in ${["doing", "review"]} then 'pending'
          else ${projectTask.state} end`,
        updatedAt: sql`now()`,
      })
      .where(sameTask(key));
    return readTask(tx, key);
  });
}

export interface OpenPulls {
  readonly repo: InstalledRepository;
  readonly numbers: number[];
}

const isOpenIn = (workspaceId: string, projectId: string, githubId: number) =>
  and(
    eq(projectTask.workspaceId, workspaceId),
    eq(projectTask.projectId, projectId),
    eq(projectTask.pullRepositoryId, githubId),
    eq(projectTask.pullState, "open"),
  );

/** Los cambios abiertos de las tareas, primero los que hace más que no se miran. Nada si no hay. */
export function findOpenPulls(
  db: Db,
  workspaceId: string,
  projectId: string,
  limit: number,
): Promise<OpenPulls | undefined> {
  return withScope(db, { workspaceId }, async (tx) => {
    const repo = await readableRepository(tx, { workspaceId, projectId });
    if (repo === undefined) return undefined;
    const rows = await tx
      .select({ number: projectTask.pullNumber })
      .from(projectTask)
      .where(isOpenIn(workspaceId, projectId, repo.githubId))
      .groupBy(projectTask.pullNumber)
      .orderBy(asc(sql`min(${projectTask.pullCheckedAt})`))
      .limit(limit);
    const numbers = rows.flatMap(({ number }) => (number === null ? [] : [number]));
    return numbers.length === 0 ? undefined : { repo, numbers };
  });
}

/** Guarda cómo están. De los que GitHub no encuentra solo se apunta que se miraron. */
export async function savePulls(
  db: Db,
  { workspaceId, projectId }: { readonly workspaceId: string; readonly projectId: string },
  { repo, numbers }: OpenPulls,
  states: ReadonlyMap<number, TaskPullState>,
): Promise<void> {
  const mine = isOpenIn(workspaceId, projectId, repo.githubId);
  const settled = Map.groupBy(numbers, (number) => states.get(number) ?? "open");
  await withScope(db, { workspaceId }, async (tx) => {
    await tx
      .update(projectTask)
      .set({ pullCheckedAt: sql`now()` })
      .where(and(mine, inArray(projectTask.pullNumber, numbers)));
    for (const state of ["merged", "closed"] as const) {
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      await tx
        .update(projectTask)
        .set({ pullState: state, state: nextState(state), updatedAt: sql`now()` })
        .where(and(mine, inArray(projectTask.pullNumber, settled.get(state) ?? [])));
    }
  });
}
