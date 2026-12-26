import type { MapEdit } from "@infra-map/override";
import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { PROPOSAL_STALE_MINUTES } from "../domain/limits.ts";
import type { GithubRepository } from "../github/client.ts";
import type { InstalledRepository } from "../github/installation.ts";
import { type Db, violatedConstraint } from "./database.ts";
import type { Chooser } from "./github.ts";
import {
  analysisRun,
  appUser,
  githubRepository,
  mapProposal,
  type ProposalState,
  type RepositoryCheck,
} from "./schema.ts";
import { withScope } from "./scope.ts";
import { assertTask, linkNewPull } from "./task-pulls.ts";

// Cambios del mapa propuestos por PR (ADR-060).

export interface ProposalView {
  readonly projectId: string;
  readonly state: ProposalState;
  /** Dirección del PR; vacía mientras se crea. */
  readonly url: string | null;
  readonly edits: MapEdit[];
  readonly checks: {
    readonly id: number;
    readonly name: string;
    readonly state: RepositoryCheck["state"];
    readonly at: string;
    readonly url: string;
  }[];
  /** Quién la hizo; vacío si borró su cuenta. */
  readonly author: string | null;
  readonly createdAt: string;
  readonly checkedAt: string;
}

export interface EditingView {
  /** Proyectos en los que se pueden proponer cambios. */
  readonly projects: string[];
  /** La última propuesta de cada proyecto. */
  readonly items: ProposalView[];
}

const ofProject = (workspaceId: string, projectId: string) =>
  and(eq(githubRepository.workspaceId, workspaceId), eq(githubRepository.projectId, projectId));

const sameProject = and(
  eq(githubRepository.workspaceId, mapProposal.workspaceId),
  eq(githubRepository.projectId, mapProposal.projectId),
);

/**
 * Activa los cambios en los repositorios conectados donde la app está instalada y esta persona puede
 * escribir. Los demás se quedan como estaban: los pudo activar otro dueño.
 */
export function allowEditing(
  db: Db,
  chooser: Chooser,
  repositories: readonly GithubRepository[],
): Promise<void> {
  const byInstallation = Map.groupBy(
    repositories.filter((repo) => repo.canPush),
    (repo) => repo.installationId,
  );
  return withScope(db, chooser, async (tx) => {
    for (const [installationId, repos] of byInstallation) {
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      await tx
        .update(githubRepository)
        .set({ editorInstallationId: installationId })
        .where(
          and(
            eq(githubRepository.workspaceId, chooser.workspaceId),
            inArray(
              githubRepository.githubId,
              repos.map((repo) => repo.githubId),
            ),
          ),
        );
    }
  });
}

/** GitHub ya no da permiso con esa instalación. No hace nada si mientras tanto se activó otra. */
export async function disableEditing(
  db: Db,
  workspaceId: string,
  { githubId, installationId }: InstalledRepository,
): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx
      .update(githubRepository)
      .set({ editorInstallationId: null })
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.githubId, githubId),
          eq(githubRepository.editorInstallationId, installationId),
        ),
      ),
  );
}

export async function listEditing(db: Db, workspaceId: string): Promise<EditingView> {
  return withScope(db, { workspaceId }, async (tx) => {
    const editable = await tx
      .select({ projectId: githubRepository.projectId })
      .from(githubRepository)
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.access, "ok"),
          isNotNull(githubRepository.editorInstallationId),
        ),
      );
    const rows = await tx
      .selectDistinctOn([mapProposal.projectId], {
        proposal: mapProposal,
        fullName: githubRepository.fullName,
        author: sql<string | null>`coalesce(${appUser.name}, ${appUser.email})`,
      })
      .from(mapProposal)
      .innerJoin(githubRepository, sameProject)
      .leftJoin(appUser, eq(appUser.id, mapProposal.createdBy))
      .where(eq(mapProposal.workspaceId, workspaceId))
      .orderBy(mapProposal.projectId, desc(mapProposal.createdAt));
    return {
      projects: editable.map((row) => row.projectId),
      items: rows.map(({ proposal, fullName, author }) => ({
        projectId: proposal.projectId,
        state: proposal.state,
        url:
          proposal.number === null
            ? null
            : `https://github.com/${fullName}/pull/${proposal.number}`,
        edits: [...proposal.edits],
        checks: proposal.checks.map(({ id, name, state, runId, at }) => ({
          id,
          name,
          state,
          at,
          url: `https://github.com/${fullName}/actions/runs/${runId}`,
        })),
        author,
        createdAt: proposal.createdAt.toISOString(),
        checkedAt: proposal.checkedAt.toISOString(),
      })),
    };
  });
}

/** Commit del mapa que veía la persona y cómo se llamaban sus piezas. Exige que tenga todas las piezas que se quieren cambiar. */
async function checkMap(
  tx: Db,
  workspaceId: string,
  projectId: string,
  { analysisId, edits }: { analysisId: string; edits: readonly MapEdit[] },
): Promise<Pick<StartedProposal, "mapCommit" | "names">> {
  const [map] = await tx
    .select({
      commitSha: analysisRun.commitSha,
      names: sql<Record<string, string>>`(
        select coalesce(jsonb_object_agg(node->>'id', node->>'name'), '{}')
        from jsonb_array_elements(${analysisRun.graph}->'nodes') node)`,
    })
    .from(analysisRun)
    .where(
      and(
        eq(analysisRun.workspaceId, workspaceId),
        eq(analysisRun.projectId, projectId),
        eq(analysisRun.id, analysisId),
      ),
    );
  if (map === undefined) throw new DomainError("not_found");
  const names = new Map(Object.entries(map.names));
  if (!edits.every((edit) => names.has(edit.id))) throw new DomainError("invalid_edit");
  return { mapCommit: map.commitSha ?? undefined, names };
}

export interface StartedProposal {
  readonly id: string;
  readonly repo: InstalledRepository;
  readonly mapCommit: string | undefined;
  /** Nombre de cada pieza en ese mapa, por id. */
  readonly names: ReadonlyMap<string, string>;
}

/** Reserva la única propuesta sin terminar del proyecto, antes de hablar con GitHub. */
export async function startProposal(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  change: {
    readonly analysisId: string;
    readonly edits: readonly MapEdit[];
    readonly taskId?: string | undefined;
  },
): Promise<StartedProposal> {
  try {
    return await withScope(db, { workspaceId, userId }, async (tx) => {
      const [repo] = await tx
        .select({
          githubId: githubRepository.githubId,
          installationId: githubRepository.editorInstallationId,
        })
        .from(githubRepository)
        .where(and(ofProject(workspaceId, projectId), eq(githubRepository.access, "ok")));
      if (repo === undefined) throw new DomainError("not_found");
      const { githubId, installationId } = repo;
      if (installationId === null) throw new DomainError("editing_disabled");
      const { taskId } = change;
      if (taskId !== undefined) await assertTask(tx, { workspaceId, projectId, taskId });
      const map = await checkMap(tx, workspaceId, projectId, change);
      await tx
        .delete(mapProposal)
        .where(
          and(
            eq(mapProposal.workspaceId, workspaceId),
            eq(mapProposal.projectId, projectId),
            eq(mapProposal.state, "creating"),
            lt(
              mapProposal.createdAt,
              sql`now() - make_interval(mins => ${PROPOSAL_STALE_MINUTES})`,
            ),
          ),
        );
      const [row] = await tx
        .insert(mapProposal)
        .values({ workspaceId, projectId, edits: change.edits, createdBy: userId })
        .returning({ id: mapProposal.id });
      return { id: row!.id, repo: { githubId, installationId }, ...map };
    });
  } catch (error) {
    if (violatedConstraint(error) === "map_proposal_unfinished_key") {
      throw new DomainError("proposal_open");
    }
    throw error;
  }
}

const isCreating = (workspaceId: string, id: string) =>
  and(
    eq(mapProposal.workspaceId, workspaceId),
    eq(mapProposal.id, id),
    eq(mapProposal.state, "creating"),
  );

export async function openProposal(
  db: Db,
  workspaceId: string,
  id: string,
  number: number,
  taskId: string | undefined,
): Promise<void> {
  await withScope(db, { workspaceId }, async (tx) => {
    const [opened] = await tx
      .update(mapProposal)
      .set({ state: "open", number })
      .where(isCreating(workspaceId, id))
      .returning({ projectId: mapProposal.projectId });
    if (opened === undefined || taskId === undefined) return;
    await linkNewPull(tx, { workspaceId, ...opened }, { taskId }, number);
  });
}

/** No se llegó a crear el PR. */
export async function dropProposal(db: Db, workspaceId: string, id: string): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx.delete(mapProposal).where(isCreating(workspaceId, id)),
  );
}

export interface PendingProposal {
  readonly id: string;
  readonly number: number;
  readonly githubId: number;
  /** Instalación de la app que lee. */
  readonly installationId: number;
  /** La de la app que propone; vacía si se quitó después de crear el PR. */
  readonly editorInstallationId: number | null;
}

/** La propuesta abierta del proyecto, si la hay. `not_found` si no podemos leer su repositorio. */
export async function findOpenProposal(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<PendingProposal | undefined> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        id: mapProposal.id,
        number: mapProposal.number,
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
        editorInstallationId: githubRepository.editorInstallationId,
      })
      .from(githubRepository)
      .leftJoin(mapProposal, and(sameProject, eq(mapProposal.state, "open")))
      .where(and(ofProject(workspaceId, projectId), eq(githubRepository.access, "ok"))),
  );
  if (row === undefined) throw new DomainError("not_found");
  const { id, number, ...repo } = row;
  return id === null || number === null ? undefined : { id, number, ...repo };
}

export async function saveProposal(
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
      .update(mapProposal)
      .set({
        state: result.state,
        ...(result.checks === undefined ? {} : { checks: result.checks }),
        checkedAt: sql`now()`,
      })
      .where(
        and(
          eq(mapProposal.workspaceId, workspaceId),
          eq(mapProposal.id, id),
          eq(mapProposal.state, "open"),
        ),
      ),
  );
}
