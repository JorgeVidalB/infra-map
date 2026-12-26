import { and, count, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { DomainError } from "../domain/errors.ts";
import { MAX_TASKS_PER_PROJECT } from "../domain/limits.ts";
import { type Db, violatedConstraint } from "./database.ts";
import type { Chooser } from "./github.ts";
import {
  appUser,
  githubRepository,
  membership,
  project,
  projectTask,
  type TaskKind,
  type TaskPiece,
  type TaskPriority,
  type TaskPullState,
  type TaskState,
} from "./schema.ts";
import { withScope } from "./scope.ts";

// Tareas de un proyecto (ADR-064).

export interface TaskFields {
  readonly title: string;
  readonly detail: string;
  readonly priority: TaskPriority;
  readonly pieces: readonly TaskPiece[];
  readonly assigneeId: string | null;
}

export interface NewTask extends TaskFields {
  readonly kind: TaskKind;
  readonly ruleId: string | null;
}

export interface TaskChange extends Partial<TaskFields> {
  readonly state?: TaskState;
}

export interface TaskView extends Omit<NewTask, "assigneeId" | "pieces"> {
  readonly id: string;
  readonly state: TaskState;
  readonly pieces: TaskPiece[];
  readonly assignee: { readonly userId: string; readonly name: string } | null;
  /** El cambio de GitHub que la resuelve. */
  readonly pull: {
    readonly number: number;
    readonly state: TaskPullState;
    readonly url: string;
    readonly checkedAt: string;
  } | null;
  readonly author: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const assignee = alias(appUser, "assignee");
const author = alias(appUser, "author");

function pullOf(
  { pullNumber: number, pullState: state, pullCheckedAt }: typeof projectTask.$inferSelect,
  fullName: string | null,
): TaskView["pull"] {
  if (number === null || state === null || pullCheckedAt === null || fullName === null) return null;
  const url = `https://github.com/${fullName}/pull/${number}`;
  return { number, state, url, checkedAt: pullCheckedAt.toISOString() };
}

/** Las tareas del proyecto, de la más nueva a la más antigua. Con `taskId`, solo esa. */
async function readTasks(
  tx: Db,
  workspaceId: string,
  projectId: string,
  taskId?: string,
): Promise<TaskView[]> {
  const rows = await tx
    .select({
      task: projectTask,
      assigneeName: sql<string | null>`coalesce(${assignee.name}, ${assignee.email})`,
      author: sql<string | null>`coalesce(${author.name}, ${author.email})`,
      fullName: githubRepository.fullName,
    })
    .from(projectTask)
    .leftJoin(assignee, eq(assignee.id, projectTask.assigneeId))
    .leftJoin(author, eq(author.id, projectTask.createdBy))
    // Si el proyecto ya está conectado a otro repositorio, ese PR no es suyo.
    .leftJoin(
      githubRepository,
      and(
        eq(githubRepository.workspaceId, projectTask.workspaceId),
        eq(githubRepository.projectId, projectTask.projectId),
        eq(githubRepository.githubId, projectTask.pullRepositoryId),
      ),
    )
    .where(
      and(
        eq(projectTask.workspaceId, workspaceId),
        eq(projectTask.projectId, projectId),
        taskId === undefined ? undefined : eq(projectTask.id, taskId),
      ),
    )
    .orderBy(desc(projectTask.createdAt), desc(projectTask.id));
  return rows.map(({ task, assigneeName, author: authorName, fullName }) => ({
    id: task.id,
    kind: task.kind,
    title: task.title,
    detail: task.detail,
    priority: task.priority,
    state: task.state,
    pieces: [...task.pieces],
    ruleId: task.ruleId,
    assignee:
      task.assigneeId === null || assigneeName === null
        ? null
        : { userId: task.assigneeId, name: assigneeName },
    pull: pullOf(task, fullName),
    author: authorName,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  }));
}

const sameProject = (workspaceId: string, projectId: string) =>
  and(eq(project.workspaceId, workspaceId), eq(project.id, projectId));

/** Bloquea su fila de miembro: si a la vez lo sacan del workspace, uno de los dos espera al otro. */
async function assertMember(tx: Db, workspaceId: string, userId: string): Promise<void> {
  const [member] = await tx
    .select({ userId: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)))
    .for("share");
  if (member === undefined) throw new DomainError("not_a_member");
}

/** Un aviso con dos tareas sin cerrar. */
async function orDuplicate<T>(run: Promise<T>): Promise<T> {
  try {
    return await run;
  } catch (error) {
    if (violatedConstraint(error) === "project_task_open_rule_key") {
      throw new DomainError("already_exists");
    }
    throw error;
  }
}

export function listTasks(db: Db, workspaceId: string, projectId: string): Promise<TaskView[]> {
  return withScope(db, { workspaceId }, async (tx) => {
    const [found] = await tx
      .select({ id: project.id })
      .from(project)
      .where(sameProject(workspaceId, projectId));
    if (found === undefined) throw new DomainError("not_found");
    return readTasks(tx, workspaceId, projectId);
  });
}

export function createTask(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  task: NewTask,
): Promise<TaskView> {
  return orDuplicate(
    withScope(db, { workspaceId, userId }, async (tx) => {
      // Bloquea el proyecto: dos altas a la vez no pueden saltarse la cuota.
      const [found] = await tx
        .select({ id: project.id })
        .from(project)
        .where(sameProject(workspaceId, projectId))
        .for("update");
      if (found === undefined) throw new DomainError("not_found");
      const [total] = await tx
        .select({ value: count() })
        .from(projectTask)
        .where(and(eq(projectTask.workspaceId, workspaceId), eq(projectTask.projectId, projectId)));
      if ((total?.value ?? 0) >= MAX_TASKS_PER_PROJECT) throw new DomainError("quota_exceeded");
      if (task.assigneeId !== null) await assertMember(tx, workspaceId, task.assigneeId);
      const [row] = await tx
        .insert(projectTask)
        .values({ ...task, workspaceId, projectId, createdBy: userId })
        .returning({ id: projectTask.id });
      const [created] = await readTasks(tx, workspaceId, projectId, row!.id);
      return created!;
    }),
  );
}

export interface TaskKey {
  readonly workspaceId: string;
  readonly projectId: string;
  readonly taskId: string;
}

export const sameTask = ({ workspaceId, projectId, taskId }: TaskKey) =>
  and(
    eq(projectTask.workspaceId, workspaceId),
    eq(projectTask.projectId, projectId),
    eq(projectTask.id, taskId),
  );

export async function readTask(tx: Db, key: TaskKey): Promise<TaskView> {
  const [task] = await readTasks(tx, key.workspaceId, key.projectId, key.taskId);
  if (task === undefined) throw new DomainError("not_found");
  return task;
}

export function updateTask(db: Db, key: TaskKey, change: TaskChange): Promise<TaskView> {
  const { workspaceId } = key;
  return orDuplicate(
    withScope(db, { workspaceId }, async (tx) => {
      if (typeof change.assigneeId === "string") {
        await assertMember(tx, workspaceId, change.assigneeId);
      }
      await tx
        .update(projectTask)
        .set({ ...change, updatedAt: sql`now()` })
        .where(sameTask(key));
      return readTask(tx, key);
    }),
  );
}

export async function deleteTask(db: Db, key: TaskKey): Promise<void> {
  const rows = await withScope(db, { workspaceId: key.workspaceId }, (tx) =>
    tx.delete(projectTask).where(sameTask(key)).returning({ id: projectTask.id }),
  );
  if (rows.length === 0) throw new DomainError("not_found");
}
