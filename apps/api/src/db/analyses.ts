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
}

export interface StoredGraph {
  readonly analysisId: string;
  // El JSONB como texto, tal cual sale de Postgres: no se vuelve a parsear.
  readonly text: string;
}

const columns = {
  id: analysisRun.id,
  projectId: analysisRun.projectId,
  schemaVersion: analysisRun.schemaVersion,
  sizeBytes: analysisRun.sizeBytes,
  sha256: analysisRun.sha256,
  createdAt: analysisRun.createdAt,
};

type Row = { [K in keyof typeof columns]: (typeof columns)[K]["_"]["data"] };

function toView(row: Row): AnalysisView {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

function ofProject(workspaceId: string, projectId: string) {
  return and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId));
}

const newestFirst = [desc(analysisRun.createdAt), desc(analysisRun.id)];

/** Borra los más antiguos hasta dejar sitio para uno más (ADR-057, K4). */
async function makeRoom(tx: Db, workspaceId: string, projectId: string, total: number) {
  const extra = total - MAX_ANALYSES_PER_PROJECT + 1;
  if (extra <= 0) return;
  const oldest = tx
    .select({ id: analysisRun.id })
    .from(analysisRun)
    .where(ofProject(workspaceId, projectId))
    .orderBy(asc(analysisRun.createdAt), asc(analysisRun.id))
    .limit(extra);
  await tx
    .delete(analysisRun)
    .where(and(ofProject(workspaceId, projectId), inArray(analysisRun.id, oldest)));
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
  if (commitSha !== undefined) await makeRoom(tx, workspaceId, projectId, saved);
  else if (saved >= MAX_ANALYSES_PER_PROJECT) throw new DomainError("quota_exceeded");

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
      ...graph.health,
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
