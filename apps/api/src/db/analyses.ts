import type { Graph } from "@infra-map/graph-schema";
import { type ChangeCounts, compareGraphs, countChanges } from "@infra-map/graph-schema/compare";
import type { Light } from "@infra-map/graph-schema/problems";
import { hasCurrentRules } from "@infra-map/graph-schema/scope";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import type { IngestedGraph } from "../domain/ingest.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_ANALYSES_PER_PROJECT } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import { analysisRun, project, repository } from "./schema.ts";
import { withScope } from "./scope.ts";

// Repositorio de análisis (ADR-033, B4–B6 y B8). Toda función exige `workspaceId`.

export interface AnalysisView {
  readonly id: string;
  readonly projectId: string;
  readonly schemaVersion: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly createdAt: string;
  /** Vacío en lo que sube la CLI. */
  readonly commitSha: string | null;
  /** Con qué versión del analizador se hizo. Vacía en los mapas de antes. */
  readonly analyzerVersion: string | null;
  /** Su informe. Vacío en los mapas de antes de guardarlo. */
  readonly report: {
    readonly light: Light;
    readonly problemCount: number;
    readonly urgentCount: number;
  } | null;
  /** Qué cambió respecto al anterior (ADR-066). Vacío en el primero y en los mapas de antes. */
  readonly changes: ChangeCounts | null;
}

/** El verde de un mapa solo vale con las reglas de ahora: si faltan, es gris, como en su informe (ADR-070). */
export const currentLight = (light: Light, rules: readonly string[] | null): Light =>
  light === "green" && !hasCurrentRules(rules ?? undefined) ? "gray" : light;

export interface StoredGraph {
  readonly analysisId: string;
  // El JSONB como texto, tal cual sale de Postgres: no se vuelve a parsear.
  readonly text: string;
}

const changeColumns = {
  nodesAdded: analysisRun.nodesAdded,
  nodesRemoved: analysisRun.nodesRemoved,
  nodesChanged: analysisRun.nodesChanged,
  edgesAdded: analysisRun.edgesAdded,
  edgesRemoved: analysisRun.edgesRemoved,
  problemsAdded: analysisRun.problemsAdded,
  problemsRemoved: analysisRun.problemsRemoved,
};

const columns = {
  id: analysisRun.id,
  projectId: analysisRun.projectId,
  schemaVersion: analysisRun.schemaVersion,
  sizeBytes: analysisRun.sizeBytes,
  sha256: analysisRun.sha256,
  createdAt: analysisRun.createdAt,
  commitSha: analysisRun.commitSha,
  analyzerVersion: analysisRun.analyzerVersion,
  rules: analysisRun.rules,
  light: analysisRun.light,
  problemCount: analysisRun.problemCount,
  urgentCount: analysisRun.urgentCount,
  ...changeColumns,
};

type Row = Pick<typeof analysisRun.$inferSelect, keyof typeof columns>;

function toView(row: Row): AnalysisView {
  const { id, projectId, schemaVersion, sizeBytes, sha256, commitSha, analyzerVersion } = row;
  const { light, problemCount, urgentCount } = row;
  return {
    id,
    projectId,
    schemaVersion,
    sizeBytes,
    sha256,
    createdAt: row.createdAt.toISOString(),
    commitSha,
    analyzerVersion,
    report:
      light === null || problemCount === null || urgentCount === null
        ? null
        : { light: currentLight(light, row.rules), problemCount, urgentCount },
    changes: changesOf(row),
  };
}

function changesOf(row: Row): ChangeCounts | null {
  const { nodesAdded, nodesRemoved, nodesChanged, edgesAdded, edgesRemoved } = row;
  const { problemsAdded, problemsRemoved } = row;
  // Van todas o ninguna: lo exige la tabla.
  if (nodesAdded === null || nodesRemoved === null || nodesChanged === null) return null;
  if (edgesAdded === null || edgesRemoved === null) return null;
  if (problemsAdded === null || problemsRemoved === null) return null;
  return {
    nodesAdded,
    nodesRemoved,
    nodesChanged,
    edgesAdded,
    edgesRemoved,
    problemsAdded,
    problemsRemoved,
  };
}

function ofProject(workspaceId: string, projectId: string) {
  return and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId));
}

const newestFirst = [desc(analysisRun.createdAt), desc(analysisRun.id)];

/** Suma de las cuentas; nula si no se conocen. */
const changeTotal = sql.join(Object.values(changeColumns), sql` + `);

/**
 * Borra hasta dejar sitio para uno más (ADR-057, K4): primero los más antiguos que no cambiaron nada, porque el mapa
 * de antes dice lo mismo, y después los más antiguos (ADR-066, H8).
 */
async function makeRoom(tx: Db, workspaceId: string, projectId: string, total: number) {
  const extra = total - MAX_ANALYSES_PER_PROJECT + 1;
  if (extra <= 0) return;
  const oldest = tx
    .select({ id: analysisRun.id })
    .from(analysisRun)
    .where(ofProject(workspaceId, projectId))
    .orderBy(
      sql`coalesce(${changeTotal} = 0, false) desc`,
      asc(analysisRun.createdAt),
      asc(analysisRun.id),
    )
    .limit(extra);
  await tx
    .delete(analysisRun)
    .where(and(ofProject(workspaceId, projectId), inArray(analysisRun.id, oldest)));
}

/** Las cuentas de lo que cambió desde un mapa guardado, que pasó el mismo validador. */
async function changesSince(tx: Db, workspaceId: string, analysisId: string, graph: Graph) {
  const [previous] = await tx
    .select({ graph: analysisRun.graph })
    .from(analysisRun)
    .where(and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.id, analysisId)));
  return previous && countChanges(compareGraphs(previous.graph as Graph, graph));
}

/**
 * Guarda un análisis dentro de la transacción de quien llama, con el proyecto bloqueado. Con
 * `commitSha` viene de un análisis en segundo plano: si el proyecto está lleno, sustituye al más
 * antiguo. Una subida de la CLI se rechaza.
 */
export async function insertAnalysis(
  tx: Db,
  workspaceId: string,
  projectId: string,
  graph: IngestedGraph,
  commitSha?: string,
): Promise<{ analysis: AnalysisView; duplicate: boolean }> {
  // Bloquea el proyecto: serializa las subidas, así la cuota y la deduplicación son exactas.
  const [proj] = await tx
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
    .for("update");
  if (proj === undefined) throw new DomainError("not_found");

  const [last] = await tx
    .select(columns)
    .from(analysisRun)
    .where(ofProject(workspaceId, projectId))
    .orderBy(...newestFirst)
    .limit(1);
  if (last !== undefined && last.sha256 === graph.sha256) {
    // Las reglas del informe pueden haber cambiado desde entonces.
    await tx
      .update(analysisRun)
      .set(graph.health)
      .where(and(ofProject(workspaceId, projectId), eq(analysisRun.id, last.id)));
    return { analysis: toView(last), duplicate: true };
  }

  const [total] = await tx
    .select({ value: count() })
    .from(analysisRun)
    .where(ofProject(workspaceId, projectId));
  const saved = total?.value ?? 0;
  if (commitSha === undefined && saved >= MAX_ANALYSES_PER_PROJECT) {
    throw new DomainError("quota_exceeded");
  }
  // Antes de hacer sitio: el anterior puede ser el que se borra.
  const changes = last && (await changesSince(tx, workspaceId, last.id, graph.value));
  if (commitSha !== undefined) await makeRoom(tx, workspaceId, projectId, saved);

  const [row] = await tx
    .insert(analysisRun)
    .values({
      workspaceId,
      projectId,
      schemaVersion: graph.schemaVersion,
      graph: graph.value,
      sizeBytes: graph.sizeBytes,
      sha256: graph.sha256,
      commitSha,
      analyzerVersion: graph.analyzerVersion,
      rules: graph.rules,
      ...graph.health,
      ...changes,
    })
    .returning(columns);

  // Los repos del análisis (B4): se crean la primera vez que aparecen.
  await tx
    .insert(repository)
    .values(graph.repositories.map((name) => ({ workspaceId, projectId, name })))
    .onConflictDoNothing();

  return { analysis: toView(row!), duplicate: false };
}

export async function addAnalysis(
  db: Db,
  workspaceId: string,
  projectId: string,
  graph: IngestedGraph,
): Promise<{ analysis: AnalysisView; duplicate: boolean }> {
  return withScope(db, { workspaceId }, (tx) => insertAnalysis(tx, workspaceId, projectId, graph));
}

export async function listAnalyses(
  db: Db,
  workspaceId: string,
  projectId: string,
  limit: number,
): Promise<AnalysisView[]> {
  return withScope(db, { workspaceId }, async (tx) => {
    // Comprueba el proyecto para distinguir "sin análisis" de "no existe".
    const [proj] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .limit(1);
    if (proj === undefined) throw new DomainError("not_found");
    const rows = await tx
      .select(columns)
      .from(analysisRun)
      .where(ofProject(workspaceId, projectId))
      .orderBy(...newestFirst)
      .limit(limit);
    return rows.map(toView);
  });
}

export async function readGraph(
  db: Db,
  workspaceId: string,
  projectId: string,
  analysisId?: string | undefined,
): Promise<StoredGraph> {
  const where =
    analysisId === undefined
      ? ofProject(workspaceId, projectId)
      : and(ofProject(workspaceId, projectId), eq(analysisRun.id, analysisId));
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({ analysisId: analysisRun.id, text: sql<string>`${analysisRun.graph}::text` })
      .from(analysisRun)
      .where(where)
      .orderBy(...newestFirst)
      .limit(1),
  );
  if (row === undefined) throw new DomainError("not_found");
  return row;
}
