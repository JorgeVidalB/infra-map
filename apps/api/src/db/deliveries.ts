import type { Graph } from "@infra-map/graph-schema";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";

import {
  type DeliveryContent,
  type DeliveryFacts,
  deliveryFacts,
  type DeliveryTexts,
} from "../domain/delivery.ts";
import { changesSince, type DeliveryChanges } from "../domain/delivery-changes.ts";
import { withLastReview } from "../domain/delivery-review.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_DELIVERIES_PER_PROJECT } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import type { Chooser } from "./github.ts";
import {
  analysisRun,
  appUser,
  delivery,
  githubRepository,
  project,
  projectTask,
  repositoryChecks,
  reviewReport,
} from "./schema.ts";
import { withScope } from "./scope.ts";

// Entregas de un proyecto (ADR-065, C5–C8). Una entrega no cambia nunca: se hace otra.

export interface DeliveryView {
  readonly id: string;
  readonly version: number;
  readonly createdAt: string;
  /** Quién la hizo, si dio su nombre y sigue teniendo cuenta. Su correo no sale. */
  readonly author: string | null;
}

export interface NewDelivery {
  /** El mapa que vio la persona al revisarla. */
  readonly analysisId: string;
  readonly projectName: string;
  readonly texts: DeliveryTexts;
  readonly taskIds: readonly string[];
  /** La entrega con la que se compara, si se eligió una. */
  readonly sinceId?: string | undefined;
}

const ofProject = (workspaceId: string, projectId: string) =>
  and(eq(delivery.workspaceId, workspaceId), eq(delivery.projectId, projectId));

const columns = {
  id: delivery.id,
  version: delivery.version,
  createdAt: delivery.createdAt,
  author: appUser.name,
};

const toView = (row: Omit<DeliveryView, "createdAt"> & { createdAt: Date }): DeliveryView => ({
  id: row.id,
  version: row.version,
  createdAt: row.createdAt.toISOString(),
  author: row.author,
});

/** El último mapa y lo que se sabe de su repositorio. `not_found` si el proyecto no tiene ninguno. */
export async function currentMap(
  tx: Db,
  workspaceId: string,
  projectId: string,
): Promise<{ analysisId: string; graph: Graph; known: Parameters<typeof deliveryFacts>[1] }> {
  const [run] = await tx
    .select({ id: analysisRun.id, graph: analysisRun.graph, commitSha: analysisRun.commitSha })
    .from(analysisRun)
    .where(and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId)))
    .orderBy(desc(analysisRun.createdAt), desc(analysisRun.id))
    .limit(1);
  if (run === undefined) throw new DomainError("not_found");
  const [github] = await tx
    .select({
      fullName: githubRepository.fullName,
      access: githubRepository.access,
      items: repositoryChecks.items,
    })
    .from(githubRepository)
    .leftJoin(
      repositoryChecks,
      and(
        eq(repositoryChecks.workspaceId, githubRepository.workspaceId),
        eq(repositoryChecks.projectId, githubRepository.projectId),
      ),
    )
    .where(
      and(eq(githubRepository.workspaceId, workspaceId), eq(githubRepository.projectId, projectId)),
    );
  // Con el permiso retirado, las comprobaciones guardadas ya no valen.
  const checks = github?.access === "ok" ? (github.items ?? []) : [];
  return {
    analysisId: run.id,
    // Se validó al guardarlo.
    graph: run.graph as unknown as Graph,
    known: {
      repository: github?.fullName ?? null,
      commitSha: run.commitSha,
      checks: checks.map(({ name, state }) => ({ name, state })),
    },
  };
}

async function currentFacts(tx: Db, workspaceId: string, projectId: string) {
  const { analysisId, graph, known } = await currentMap(tx, workspaceId, projectId);
  const facts = deliveryFacts(graph, known);
  const [review] = await tx
    .select({
      version: reviewReport.version,
      createdAt: reviewReport.createdAt,
      content: reviewReport.content,
    })
    .from(reviewReport)
    .where(and(eq(reviewReport.workspaceId, workspaceId), eq(reviewReport.projectId, projectId)))
    .orderBy(desc(reviewReport.version))
    .limit(1);
  if (review === undefined) return { analysisId, facts };
  const closed = { ...review, createdAt: review.createdAt.toISOString() };
  return { analysisId, facts: withLastReview(facts, graph, closed) };
}

/** Lo que llevaría una entrega hecha ahora, y qué cambió desde cada una de las guardadas. No guarda nada. */
export function previewDelivery(db: Db, workspaceId: string, projectId: string) {
  return withScope(db, { workspaceId }, async (tx) => {
    const current = await currentFacts(tx, workspaceId, projectId);
    const rows = await tx
      .select(earlier)
      .from(delivery)
      .where(ofProject(workspaceId, projectId))
      .orderBy(desc(delivery.version));
    const comparisons = rows.map((row) => ({
      id: row.id,
      changes: changesFrom(row, current.facts),
    }));
    return { ...current, comparisons };
  });
}

const earlier = {
  id: delivery.id,
  version: delivery.version,
  createdAt: delivery.createdAt,
  content: delivery.content,
};

const changesFrom = (
  row: { version: number; createdAt: Date; content: DeliveryContent },
  facts: DeliveryFacts,
): DeliveryChanges => changesSince({ ...row, createdAt: row.createdAt.toISOString() }, facts);

/** Qué cambió desde una entrega del proyecto. `not_found` si no es suya o se borró. */
async function changesSinceId(
  tx: Db,
  workspaceId: string,
  projectId: string,
  sinceId: string,
  facts: DeliveryFacts,
): Promise<DeliveryChanges> {
  const [row] = await tx
    .select(earlier)
    .from(delivery)
    .where(and(ofProject(workspaceId, projectId), eq(delivery.id, sinceId)));
  if (row === undefined) throw new DomainError("not_found");
  return changesFrom(row, facts);
}

export async function listDeliveries(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<DeliveryView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select(columns)
      .from(delivery)
      .leftJoin(appUser, eq(appUser.id, delivery.createdBy))
      .where(ofProject(workspaceId, projectId))
      .orderBy(desc(delivery.version)),
  );
  return rows.map(toView);
}

export async function readDelivery(
  db: Db,
  workspaceId: string,
  projectId: string,
  deliveryId: string,
): Promise<DeliveryView & { content: DeliveryContent }> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({ ...columns, content: delivery.content })
      .from(delivery)
      .leftJoin(appUser, eq(appUser.id, delivery.createdBy))
      .where(and(ofProject(workspaceId, projectId), eq(delivery.id, deliveryId))),
  );
  if (row === undefined) throw new DomainError("not_found");
  return { ...toView(row), content: row.content };
}

/** Las tareas elegidas, en su orden. `not_found` si alguna no es del proyecto. */
async function chosenTasks(
  tx: Db,
  workspaceId: string,
  projectId: string,
  ids: readonly string[],
): Promise<DeliveryContent["tasks"]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: projectTask.id, title: projectTask.title, state: projectTask.state })
    .from(projectTask)
    .where(
      and(
        eq(projectTask.workspaceId, workspaceId),
        eq(projectTask.projectId, projectId),
        inArray(projectTask.id, [...ids]),
      ),
    );
  const byId = new Map(rows.map(({ id, ...task }) => [id, task]));
  return ids.map((id) => {
    const task = byId.get(id);
    if (task === undefined) throw new DomainError("not_found");
    return task;
  });
}

export function createDelivery(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  { analysisId, projectName, texts, taskIds, sinceId }: NewDelivery,
): Promise<DeliveryView> {
  return withScope(db, { workspaceId }, async (tx) => {
    // Suma una y bloquea el proyecto: dos a la vez no comparten número ni pasan del máximo.
    const [numbered] = await tx
      .update(project)
      .set({ lastDelivery: sql`${project.lastDelivery} + 1` })
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .returning({ version: project.lastDelivery });
    if (numbered === undefined) throw new DomainError("not_found");
    const [saved] = await tx
      .select({ value: count() })
      .from(delivery)
      .where(ofProject(workspaceId, projectId));
    if ((saved?.value ?? 0) >= MAX_DELIVERIES_PER_PROJECT) throw new DomainError("quota_exceeded");

    const current = await currentFacts(tx, workspaceId, projectId);
    // Se entrega lo que se revisó.
    if (current.analysisId !== analysisId) throw new DomainError("map_outdated");
    const { facts } = current;
    const isUrgent = facts.report.urgentCount > 0;
    if (isUrgent && texts.urgentReason.trim() === "") throw new DomainError("reason_required");
    const content: DeliveryContent = {
      projectName,
      facts,
      texts: isUrgent ? texts : { ...texts, urgentReason: "" },
      tasks: await chosenTasks(tx, workspaceId, projectId, taskIds),
      ...(sinceId === undefined
        ? {}
        : { changes: await changesSinceId(tx, workspaceId, projectId, sinceId, facts) }),
    };
    const [row] = await tx
      .insert(delivery)
      .values({ workspaceId, projectId, version: numbered.version, content, createdBy: userId })
      .returning({ id: delivery.id, createdAt: delivery.createdAt });
    const [author] = await tx
      .select({ name: appUser.name })
      .from(appUser)
      .where(eq(appUser.id, userId));
    return toView({ ...row!, version: numbered.version, author: author?.name ?? null });
  });
}

/** Su número no se vuelve a usar: puede que ya se haya enviado. */
export async function deleteDelivery(
  db: Db,
  workspaceId: string,
  projectId: string,
  deliveryId: string,
): Promise<void> {
  const deleted = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(delivery)
      .where(and(ofProject(workspaceId, projectId), eq(delivery.id, deliveryId)))
      .returning({ id: delivery.id }),
  );
  if (deleted.length === 0) throw new DomainError("not_found");
}
