import {
  buildReviewReport,
  isComplete,
  type ReviewDraft,
  type ReviewMap,
  type ReviewReport,
} from "@infra-map/graph-schema/review-report";
import { and, count, desc, eq, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { MAX_REVIEWS_PER_PROJECT } from "../domain/limits.ts";
import { reviewMap } from "../domain/review.ts";
import type { Db } from "./database.ts";
import { currentMap } from "./deliveries.ts";
import type { Chooser } from "./github.ts";
import { appUser, project, reviewDraft, reviewReport } from "./schema.ts";
import { withScope } from "./scope.ts";

// Informes de revisión de un proyecto (ADR-068). El borrador se cambia; un informe cerrado, nunca.

export interface ReviewView {
  readonly id: string;
  readonly version: number;
  readonly createdAt: string;
  /** Quién lo cerró, si dio su nombre y sigue teniendo cuenta. Su correo no sale. */
  readonly author: string | null;
}

export interface SavedDraft {
  readonly revision: number;
  readonly updatedAt: string;
}

const ofProject = (workspaceId: string, projectId: string) =>
  and(eq(reviewReport.workspaceId, workspaceId), eq(reviewReport.projectId, projectId));
const draftOf = (workspaceId: string, projectId: string) =>
  and(eq(reviewDraft.workspaceId, workspaceId), eq(reviewDraft.projectId, projectId));

const columns = {
  id: reviewReport.id,
  version: reviewReport.version,
  createdAt: reviewReport.createdAt,
  author: appUser.name,
};

const toView = (row: Omit<ReviewView, "createdAt"> & { createdAt: Date }): ReviewView => ({
  id: row.id,
  version: row.version,
  createdAt: row.createdAt.toISOString(),
  author: row.author,
});

/** El borrador, si hay, y lo que dice el último mapa. `not_found` si el proyecto no tiene ninguno. */
export function readReviewDraft(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<{
  analysisId: string;
  map: ReviewMap;
  draft: (SavedDraft & { content: ReviewDraft }) | null;
}> {
  return withScope(db, { workspaceId }, async (tx) => {
    const { analysisId, graph, known } = await currentMap(tx, workspaceId, projectId);
    const [row] = await tx.select().from(reviewDraft).where(draftOf(workspaceId, projectId));
    return {
      analysisId,
      map: reviewMap(graph, known),
      draft:
        row === undefined
          ? null
          : {
              revision: row.revision,
              updatedAt: row.updatedAt.toISOString(),
              content: row.content,
            },
    };
  });
}

/** Guarda el borrador encima de la revisión que vio la persona; 0, si no había ninguno. */
export function saveReviewDraft(
  db: Db,
  workspaceId: string,
  projectId: string,
  { revision, content }: { revision: number; content: ReviewDraft },
): Promise<SavedDraft> {
  return withScope(db, { workspaceId }, async (tx) => {
    // Bloquea el proyecto: dos primeros guardados a la vez no chocan.
    const [found] = await tx
      .select({ id: project.id })
      .from(project)
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .for("update");
    if (found === undefined) throw new DomainError("not_found");
    const saved = { revision: reviewDraft.revision, updatedAt: reviewDraft.updatedAt };
    const [row] =
      revision === 0
        ? await tx
            .insert(reviewDraft)
            .values({ workspaceId, projectId, revision: 1, content })
            .onConflictDoNothing()
            .returning(saved)
        : await tx
            .update(reviewDraft)
            .set({ content, revision: revision + 1, updatedAt: sql`now()` })
            .where(and(draftOf(workspaceId, projectId), eq(reviewDraft.revision, revision)))
            .returning(saved);
    if (row === undefined) throw new DomainError("draft_changed");
    return { revision: row.revision, updatedAt: row.updatedAt.toISOString() };
  });
}

/** Cierra el borrador guardado: queda una versión que ya no cambia, y el borrador sigue para la siguiente. */
export function closeReview(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  { analysisId, revision }: { analysisId: string; revision: number },
): Promise<ReviewView> {
  return withScope(db, { workspaceId }, async (tx) => {
    // Suma uno y bloquea el proyecto: dos a la vez no comparten número ni pasan del máximo.
    const [numbered] = await tx
      .update(project)
      .set({ lastReview: sql`${project.lastReview} + 1` })
      .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)))
      .returning({ version: project.lastReview });
    if (numbered === undefined) throw new DomainError("not_found");
    const [saved] = await tx
      .select({ value: count() })
      .from(reviewReport)
      .where(ofProject(workspaceId, projectId));
    if ((saved?.value ?? 0) >= MAX_REVIEWS_PER_PROJECT) throw new DomainError("quota_exceeded");

    const current = await currentMap(tx, workspaceId, projectId);
    // Se cierra lo que se revisó.
    if (current.analysisId !== analysisId) throw new DomainError("map_outdated");
    const [draft] = await tx.select().from(reviewDraft).where(draftOf(workspaceId, projectId));
    if (draft?.revision !== revision) throw new DomainError("draft_changed");
    const map = reviewMap(current.graph, current.known);
    if (!isComplete(draft.content, map)) throw new DomainError("review_incomplete");
    const [row] = await tx
      .insert(reviewReport)
      .values({
        workspaceId,
        projectId,
        version: numbered.version,
        content: buildReviewReport(draft.content, map),
        createdBy: userId,
      })
      .returning({ id: reviewReport.id, createdAt: reviewReport.createdAt });
    const [author] = await tx
      .select({ name: appUser.name })
      .from(appUser)
      .where(eq(appUser.id, userId));
    return toView({ ...row!, version: numbered.version, author: author?.name ?? null });
  });
}

export async function listReviews(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<ReviewView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select(columns)
      .from(reviewReport)
      .leftJoin(appUser, eq(appUser.id, reviewReport.createdBy))
      .where(ofProject(workspaceId, projectId))
      .orderBy(desc(reviewReport.version)),
  );
  return rows.map(toView);
}

export async function readReview(
  db: Db,
  workspaceId: string,
  projectId: string,
  reviewId: string,
): Promise<ReviewView & { content: ReviewReport }> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({ ...columns, content: reviewReport.content })
      .from(reviewReport)
      .leftJoin(appUser, eq(appUser.id, reviewReport.createdBy))
      .where(and(ofProject(workspaceId, projectId), eq(reviewReport.id, reviewId))),
  );
  if (row === undefined) throw new DomainError("not_found");
  return { ...toView(row), content: row.content };
}

/** Su número no se vuelve a usar: puede que ya se haya enviado. */
export async function deleteReview(
  db: Db,
  workspaceId: string,
  projectId: string,
  reviewId: string,
): Promise<void> {
  const deleted = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(reviewReport)
      .where(and(ofProject(workspaceId, projectId), eq(reviewReport.id, reviewId)))
      .returning({ id: reviewReport.id }),
  );
  if (deleted.length === 0) throw new DomainError("not_found");
}
