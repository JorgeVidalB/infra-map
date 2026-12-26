import { and, desc, eq, lt, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { PROPOSAL_STALE_MINUTES } from "../domain/limits.ts";
import type { InstalledRepository } from "../github/installation.ts";
import { piecePath, type PieceRequest } from "../github/pieces.ts";
import { type Db, violatedConstraint } from "./database.ts";
import type { Chooser } from "./github.ts";
import type { PendingProposal, ProposalView } from "./proposals.ts";
import { appUser, githubRepository, pieceProposal, type RepositoryCheck } from "./schema.ts";
import { withScope } from "./scope.ts";
import { assertTask, linkNewPull } from "./task-pulls.ts";

// Piezas nuevas propuestas por PR (ADR-062). Dónde se puede proponer lo dice `listEditing`.

export interface PieceView extends Omit<ProposalView, "edits">, PieceRequest {
  /** Carpeta de la pieza en el repositorio. */
  readonly path: string;
}

const sameProject = and(
  eq(githubRepository.workspaceId, pieceProposal.workspaceId),
  eq(githubRepository.projectId, pieceProposal.projectId),
);

const readable = (workspaceId: string, projectId: string) =>
  and(
    eq(githubRepository.workspaceId, workspaceId),
    eq(githubRepository.projectId, projectId),
    eq(githubRepository.access, "ok"),
  );

/** La última pieza propuesta en cada proyecto. */
export async function listPieces(db: Db, workspaceId: string): Promise<PieceView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .selectDistinctOn([pieceProposal.projectId], {
        piece: pieceProposal,
        fullName: githubRepository.fullName,
        author: sql<string | null>`coalesce(${appUser.name}, ${appUser.email})`,
      })
      .from(pieceProposal)
      .innerJoin(githubRepository, sameProject)
      .leftJoin(appUser, eq(appUser.id, pieceProposal.createdBy))
      .where(eq(pieceProposal.workspaceId, workspaceId))
      .orderBy(pieceProposal.projectId, desc(pieceProposal.createdAt)),
  );
  return rows.map(({ piece, fullName, author }) => ({
    projectId: piece.projectId,
    template: piece.template,
    name: piece.name,
    folder: piece.folder,
    path: piecePath(piece),
    state: piece.state,
    url: piece.number === null ? null : `https://github.com/${fullName}/pull/${piece.number}`,
    checks: piece.checks.map(({ id, name, state, runId, at }) => ({
      id,
      name,
      state,
      at,
      url: `https://github.com/${fullName}/actions/runs/${runId}`,
    })),
    author,
    createdAt: piece.createdAt.toISOString(),
    checkedAt: piece.checkedAt.toISOString(),
  }));
}

async function editableRepository(
  tx: Db,
  workspaceId: string,
  projectId: string,
): Promise<InstalledRepository> {
  const [repo] = await tx
    .select({
      githubId: githubRepository.githubId,
      installationId: githubRepository.editorInstallationId,
    })
    .from(githubRepository)
    .where(readable(workspaceId, projectId));
  if (repo === undefined) throw new DomainError("not_found");
  const { githubId, installationId } = repo;
  if (installationId === null) throw new DomainError("editing_disabled");
  return { githubId, installationId };
}

/** El repositorio del proyecto, si se puede escribir en él. */
export function findEditable(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<InstalledRepository> {
  return withScope(db, { workspaceId }, (tx) => editableRepository(tx, workspaceId, projectId));
}

/** Reserva la única pieza sin terminar del proyecto, antes de hablar con GitHub. */
export async function startPiece(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  { template, name, folder }: PieceRequest,
  taskId: string | undefined,
): Promise<{ readonly id: string; readonly repo: InstalledRepository }> {
  try {
    return await withScope(db, { workspaceId, userId }, async (tx) => {
      const repo = await editableRepository(tx, workspaceId, projectId);
      if (taskId !== undefined) await assertTask(tx, { workspaceId, projectId, taskId });
      await tx
        .delete(pieceProposal)
        .where(
          and(
            eq(pieceProposal.workspaceId, workspaceId),
            eq(pieceProposal.projectId, projectId),
            eq(pieceProposal.state, "creating"),
            lt(
              pieceProposal.createdAt,
              sql`now() - make_interval(mins => ${PROPOSAL_STALE_MINUTES})`,
            ),
          ),
        );
      const [row] = await tx
        .insert(pieceProposal)
        .values({ workspaceId, projectId, template, name, folder, createdBy: userId })
        .returning({ id: pieceProposal.id });
      return { id: row!.id, repo };
    });
  } catch (error) {
    if (violatedConstraint(error) === "piece_proposal_unfinished_key") {
      throw new DomainError("proposal_open");
    }
    throw error;
  }
}

const inState = (workspaceId: string, id: string, state: "creating" | "open") =>
  and(
    eq(pieceProposal.workspaceId, workspaceId),
    eq(pieceProposal.id, id),
    eq(pieceProposal.state, state),
  );

export async function openPiece(
  db: Db,
  workspaceId: string,
  id: string,
  number: number,
  taskId: string | undefined,
): Promise<void> {
  await withScope(db, { workspaceId }, async (tx) => {
    const [opened] = await tx
      .update(pieceProposal)
      .set({ state: "open", number })
      .where(inState(workspaceId, id, "creating"))
      .returning({ projectId: pieceProposal.projectId });
    if (opened === undefined || taskId === undefined) return;
    await linkNewPull(tx, { workspaceId, ...opened }, { taskId }, number);
  });
}

/** No se llegó a crear el PR. */
export async function dropPiece(db: Db, workspaceId: string, id: string): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx.delete(pieceProposal).where(inState(workspaceId, id, "creating")),
  );
}

/** La pieza del proyecto con el PR abierto, si la hay. */
export async function findOpenPiece(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<PendingProposal | undefined> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        id: pieceProposal.id,
        number: pieceProposal.number,
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
        editorInstallationId: githubRepository.editorInstallationId,
      })
      .from(githubRepository)
      .leftJoin(pieceProposal, and(sameProject, eq(pieceProposal.state, "open")))
      .where(readable(workspaceId, projectId)),
  );
  if (row === undefined) throw new DomainError("not_found");
  const { id, number, ...repo } = row;
  return id === null || number === null ? undefined : { id, number, ...repo };
}

export async function savePiece(
  db: Db,
  workspaceId: string,
  id: string,
  result: {
    readonly state: "open" | "merged" | "closed";
    /** Sin valor, se conservan las guardadas. */
    readonly checks: readonly RepositoryCheck[] | undefined;
  },
): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx
      .update(pieceProposal)
      .set({
        state: result.state,
        ...(result.checks === undefined ? {} : { checks: result.checks }),
        checkedAt: sql`now()`,
      })
      .where(inState(workspaceId, id, "open")),
  );
}
