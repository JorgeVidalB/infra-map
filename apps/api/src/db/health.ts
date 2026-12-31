import type { Light } from "@infra-map/graph-schema/problems";
import { hasCurrentRules } from "@infra-map/graph-schema/scope";
import { and, asc, desc, eq, notInArray, sql } from "drizzle-orm";

import { MAX_PROJECTS_PER_WORKSPACE } from "../domain/limits.ts";
import { currentLight } from "./analyses.ts";
import type { Db } from "./database.ts";
import { analysisRun, CLOSED_TASK_STATES, project, projectTask } from "./schema.ts";
import { withScope } from "./scope.ts";

// La salud de cada proyecto, para la lista (ADR-064, T9). Las comprobaciones de GitHub van aparte, en
// `checks.ts`.

export interface HealthView {
  readonly projectId: string;
  /** El informe de su último mapa. Vacío si no tiene, o si es de antes de guardarlo. */
  readonly report: {
    readonly light: Light;
    readonly problemCount: number;
    readonly urgentCount: number;
  } | null;
  /** Al último mapa le faltan reglas de ahora: hay que analizarlo otra vez (ADR-070). */
  readonly newRules: boolean;
  /** Sus tareas sin cerrar. */
  readonly tasks: {
    readonly open: number;
    readonly high: number;
    /** Esperan a que alguien las compruebe. */
    readonly review: number;
  };
}

export function listHealth(db: Db, workspaceId: string): Promise<HealthView[]> {
  return withScope(db, { workspaceId }, (tx) => healthIn(tx, workspaceId));
}

/** Como `listHealth`, dentro de una transacción que ya tiene el ámbito del workspace. */
export async function healthIn(tx: Db, workspaceId: string): Promise<HealthView[]> {
  const latest = tx
    .select({
      id: analysisRun.id,
      light: analysisRun.light,
      rules: analysisRun.rules,
      problemCount: analysisRun.problemCount,
      urgentCount: analysisRun.urgentCount,
    })
    .from(analysisRun)
    .where(
      and(eq(analysisRun.workspaceId, project.workspaceId), eq(analysisRun.projectId, project.id)),
    )
    .orderBy(desc(analysisRun.createdAt), desc(analysisRun.id))
    .limit(1)
    .as("latest");
  const maps = await tx
    .select({
      projectId: project.id,
      analysisId: latest.id,
      light: latest.light,
      rules: latest.rules,
      problemCount: latest.problemCount,
      urgentCount: latest.urgentCount,
    })
    .from(project)
    .leftJoinLateral(latest, sql`true`)
    .where(eq(project.workspaceId, workspaceId))
    .orderBy(asc(project.name))
    .limit(MAX_PROJECTS_PER_WORKSPACE);
  const tasks = await tx
    .select({
      projectId: projectTask.projectId,
      open: sql<number>`count(*)::int`,
      high: sql<number>`(count(*) filter (where ${projectTask.priority} = 'high'))::int`,
      review: sql<number>`(count(*) filter (where ${projectTask.state} = 'review'))::int`,
    })
    .from(projectTask)
    .where(
      and(
        eq(projectTask.workspaceId, workspaceId),
        notInArray(projectTask.state, [...CLOSED_TASK_STATES]),
      ),
    )
    .groupBy(projectTask.projectId);
  const byProject = new Map(tasks.map(({ projectId, ...counts }) => [projectId, counts]));
  return maps.map(({ projectId, analysisId, light, rules, problemCount, urgentCount }) => ({
    projectId,
    report:
      light === null || problemCount === null || urgentCount === null
        ? null
        : { light: currentLight(light, rules), problemCount, urgentCount },
    newRules: analysisId !== null && !hasCurrentRules(rules ?? undefined),
    tasks: byProject.get(projectId) ?? { open: 0, high: 0, review: 0 },
  }));
}
