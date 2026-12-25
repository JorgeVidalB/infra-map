import { and, eq, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import type { ChecksResult } from "../github/checks.ts";
import type { Db } from "./database.ts";
import type { WatchedRepository } from "./jobs.ts";
import { type CheckState, githubRepository, repositoryChecks } from "./schema.ts";
import { withScope } from "./scope.ts";

// Comprobaciones de GitHub Actions de cada repositorio conectado (ADR-059).

export interface ChecksView {
  readonly projectId: string;
  readonly allowed: boolean;
  readonly checkedAt: string;
  readonly checks: {
    readonly id: number;
    readonly name: string;
    readonly state: CheckState;
    readonly at: string;
    readonly url: string;
  }[];
}

const sameProject = and(
  eq(githubRepository.workspaceId, repositoryChecks.workspaceId),
  eq(githubRepository.projectId, repositoryChecks.projectId),
);

/** Las de los repositorios que podemos leer: con el permiso retirado, lo guardado ya no vale. */
export async function listChecks(db: Db, workspaceId: string): Promise<ChecksView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        projectId: repositoryChecks.projectId,
        allowed: repositoryChecks.allowed,
        items: repositoryChecks.items,
        checkedAt: repositoryChecks.checkedAt,
        fullName: githubRepository.fullName,
      })
      .from(repositoryChecks)
      .innerJoin(githubRepository, sameProject)
      .where(and(eq(repositoryChecks.workspaceId, workspaceId), eq(githubRepository.access, "ok"))),
  );
  return rows.map(({ projectId, allowed, items, checkedAt, fullName }) => ({
    projectId,
    allowed,
    checkedAt: checkedAt.toISOString(),
    checks: items.map(({ id, name, state, runId, at }) => ({
      id,
      name,
      state,
      at,
      url: `https://github.com/${fullName}/actions/runs/${runId}`,
    })),
  }));
}

/** El repositorio de un proyecto, para preguntar ahora. `not_found` si no tiene o no podemos leerlo. */
export async function findReadable(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<WatchedRepository> {
  const [repo] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
      })
      .from(githubRepository)
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
          eq(githubRepository.access, "ok"),
        ),
      ),
  );
  if (repo === undefined) throw new DomainError("not_found");
  return { workspaceId, projectId, ...repo };
}

/** Sustituye lo guardado. No hace nada si lo desconectaron o cambió mientras se preguntaba. */
export function saveChecks(
  db: Db,
  { workspaceId, projectId, githubId, installationId }: WatchedRepository,
  result: ChecksResult,
): Promise<void> {
  return withScope(db, { workspaceId }, async (tx) => {
    const [repo] = await tx
      .select({ id: githubRepository.id })
      .from(githubRepository)
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
          eq(githubRepository.githubId, githubId),
          eq(githubRepository.installationId, installationId),
        ),
      )
      .for("share");
    if (repo === undefined) return;
    const values = { allowed: result.allowed, items: result.allowed ? result.items : [] };
    await tx
      .insert(repositoryChecks)
      .values({ workspaceId, projectId, ...values })
      .onConflictDoUpdate({
        target: [repositoryChecks.workspaceId, repositoryChecks.projectId],
        set: { ...values, checkedAt: sql`now()` },
      });
  });
}
