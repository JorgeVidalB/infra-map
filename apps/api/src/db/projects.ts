import { and, asc, count, eq } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { MAX_PROJECTS_PER_WORKSPACE } from "../domain/limits.ts";
import { type Db, violatedConstraint } from "./database.ts";
import { project, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Repositorio de proyectos (ADR-033, B8). Toda función exige `workspaceId`.

export interface ProjectView {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

const columns = { id: project.id, name: project.name, createdAt: project.createdAt };

function toView(row: { id: string; name: string; createdAt: Date }): ProjectView {
  return { id: row.id, name: row.name, createdAt: row.createdAt.toISOString() };
}

/** Bloquea el workspace: dos altas a la vez no pueden saltarse la cuota. */
export async function lockWorkspace(tx: Db, workspaceId: string): Promise<void> {
  const [ws] = await tx
    .select({ id: workspace.id })
    .from(workspace)
    .where(eq(workspace.id, workspaceId))
    .for("update");
  if (ws === undefined) throw new DomainError("not_found");
}

/** Crea un proyecto si cabe en la cuota. Exige haber bloqueado el workspace. */
export async function insertProject(
  tx: Db,
  workspaceId: string,
  name: string,
): Promise<ProjectView> {
  const [total] = await tx
    .select({ value: count() })
    .from(project)
    .where(eq(project.workspaceId, workspaceId));
  if ((total?.value ?? 0) >= MAX_PROJECTS_PER_WORKSPACE) throw new DomainError("quota_exceeded");
  const [row] = await tx.insert(project).values({ workspaceId, name }).returning(columns);
  return toView(row!);
}

export async function createProject(
  db: Db,
  workspaceId: string,
  name: string,
): Promise<ProjectView> {
  try {
    return await withScope(db, { workspaceId }, async (tx) => {
      await lockWorkspace(tx, workspaceId);
      return insertProject(tx, workspaceId, name);
    });
  } catch (error) {
    if (violatedConstraint(error) === "project_workspace_id_name_key") {
      throw new DomainError("already_exists");
    }
    throw error;
  }
}

/** Borra el proyecto para siempre, con sus análisis y su conexión con GitHub (en cascada). */
export async function deleteProject(db: Db, workspaceId: string, projectId: string): Promise<void> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .returning({ id: project.id }),
  );
  if (rows.length === 0) throw new DomainError("not_found");
}

export async function listProjects(db: Db, workspaceId: string): Promise<ProjectView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select(columns)
      .from(project)
      .where(eq(project.workspaceId, workspaceId))
      .orderBy(asc(project.name))
      .limit(MAX_PROJECTS_PER_WORKSPACE),
  );
  return rows.map(toView);
}

export async function getProject(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<ProjectView> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select(columns)
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .limit(1),
  );
  if (row === undefined) throw new DomainError("not_found");
  return toView(row);
}
