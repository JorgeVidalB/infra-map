import { and, asc, eq, sql } from "drizzle-orm";

import type { Db } from "./database.ts";
import { healthIn } from "./health.ts";
import { analysisJob, githubRepository, membership, project, repositoryChecks } from "./schema.ts";
import { withScope } from "./scope.ts";

// Cómo va cada workspace de una persona, para la lista de clientes (ADR-065, C3).

export interface WorkspaceSummary {
  readonly workspaceId: string;
  readonly projectCount: number;
  /** Proyectos con algo que atender ya. */
  readonly urgentCount: number;
  /** Tareas sin cerrar. */
  readonly openTasks: number;
}

const inProject = (table: typeof githubRepository | typeof repositoryChecks | typeof analysisJob) =>
  and(eq(table.workspaceId, project.workspaceId), eq(table.projectId, project.id));

/** Proyectos cuyo mapa no se puede actualizar, o con una comprobación de GitHub que falla. */
async function failingProjects(tx: Db, workspaceId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: project.id })
    .from(project)
    .leftJoin(githubRepository, inProject(githubRepository))
    .leftJoin(repositoryChecks, inProject(repositoryChecks))
    .leftJoin(analysisJob, inProject(analysisJob))
    .where(
      and(
        eq(project.workspaceId, workspaceId),
        sql`(${githubRepository.access} <> 'ok' or ${analysisJob.state} = 'failed'
          or ${repositoryChecks.items} @> '[{"state":"failed"}]'::jsonb)`,
      ),
    );
  return new Set(rows.map((row) => row.id));
}

/** Lo mismo que pone arriba un proyecto en su lista: `urgency` en `apps/web/src/graph/health.ts`. */
async function summaryIn(tx: Db, workspaceId: string): Promise<WorkspaceSummary> {
  const projects = await healthIn(tx, workspaceId);
  const failing = await failingProjects(tx, workspaceId);
  const urgent = projects.filter(
    ({ projectId, report, tasks }) =>
      failing.has(projectId) || report?.light === "red" || tasks.high > 0,
  );
  return {
    workspaceId,
    projectCount: projects.length,
    urgentCount: urgent.length,
    openTasks: projects.reduce((total, { tasks }) => total + tasks.open, 0),
  };
}

export function summarizeWorkspaces(db: Db, userId: string): Promise<WorkspaceSummary[]> {
  return withScope(db, { userId }, async (tx) => {
    const memberships = await tx
      .select({ workspaceId: membership.workspaceId })
      .from(membership)
      .where(eq(membership.userId, userId))
      .orderBy(asc(membership.workspaceId));
    const summaries: WorkspaceSummary[] = [];
    for (const { workspaceId } of memberships) {
      // Cada workspace se lee desde su propio ámbito, sin una excepción en las políticas de RLS.
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
      // oxlint-disable-next-line no-await-in-loop -- ídem
      summaries.push(await summaryIn(tx, workspaceId));
    }
    return summaries;
  });
}
