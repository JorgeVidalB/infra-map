import { and, asc, eq, gt, inArray, lte, or, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { GITHUB_OFFER_MINUTES } from "../domain/limits.ts";
import type { GithubRepository } from "../github/client.ts";
import { type Db, violatedConstraint } from "./database.ts";
import { enqueueJob } from "./jobs.ts";
import { insertProject, lockWorkspace } from "./projects.ts";
import { githubOffer, githubRepository, project, type RepositoryAccessState } from "./schema.ts";
import { withScope } from "./scope.ts";

// Repositorios de GitHub conectados y los que se pueden conectar (ADR-055).

const PROJECT_NAME_MAX = 100;

export interface ConnectionView {
  readonly id: string;
  readonly githubId: number;
  readonly fullName: string;
  /** Si GitHub nos deja leerlo, según la última vez que se preguntó. */
  readonly access: RepositoryAccessState;
  readonly project: { readonly id: string; readonly name: string };
  readonly connectedAt: string;
}

export interface OfferView {
  readonly githubId: number;
  readonly fullName: string;
  readonly private: boolean;
  /** Ya está conectado en este workspace y podemos leerlo. */
  readonly connected: boolean;
}

/** La persona que elige, en el workspace donde lo hace. */
export interface Chooser {
  readonly workspaceId: string;
  readonly userId: string;
}

const isOffered = ({ workspaceId, userId }: Chooser) =>
  and(
    eq(githubOffer.workspaceId, workspaceId),
    eq(githubOffer.userId, userId),
    gt(githubOffer.expiresAt, sql`now()`),
  );

/** Cambia la lista de la persona por la que acaba de dar GitHub, y borra las caducadas de todos. */
export async function replaceOffers(
  db: Db,
  chooser: Chooser,
  repositories: readonly GithubRepository[],
): Promise<void> {
  const { workspaceId, userId } = chooser;
  await withScope(db, chooser, async (tx) => {
    await tx
      .delete(githubOffer)
      .where(
        or(
          and(eq(githubOffer.workspaceId, workspaceId), eq(githubOffer.userId, userId)),
          lte(githubOffer.expiresAt, sql`now()`),
        ),
      );
    if (repositories.length === 0) return;
    const expiresAt = sql`now() + make_interval(mins => ${GITHUB_OFFER_MINUTES})`;
    await tx.insert(githubOffer).values(
      repositories.map((repo) => ({
        workspaceId,
        userId,
        githubId: repo.githubId,
        installationId: repo.installationId,
        fullName: repo.fullName,
        private: repo.private,
        expiresAt,
      })),
    );
  });
}

export async function listOffers(db: Db, chooser: Chooser): Promise<OfferView[]> {
  return withScope(db, chooser, (tx) =>
    tx
      .select({
        githubId: githubOffer.githubId,
        fullName: githubOffer.fullName,
        private: githubOffer.private,
        connected: sql<boolean>`coalesce(${githubRepository.access} <> 'removed', false)`,
      })
      .from(githubOffer)
      .leftJoin(
        githubRepository,
        and(
          eq(githubRepository.workspaceId, githubOffer.workspaceId),
          eq(githubRepository.githubId, githubOffer.githubId),
        ),
      )
      .where(isOffered(chooser))
      .orderBy(asc(githubOffer.fullName)),
  );
}

export async function listConnections(db: Db, workspaceId: string): Promise<ConnectionView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        id: githubRepository.id,
        githubId: githubRepository.githubId,
        fullName: githubRepository.fullName,
        access: githubRepository.access,
        project: { id: project.id, name: project.name },
        connectedAt: githubRepository.createdAt,
      })
      .from(githubRepository)
      .innerJoin(
        project,
        and(
          eq(project.workspaceId, githubRepository.workspaceId),
          eq(project.id, githubRepository.projectId),
        ),
      )
      .where(eq(githubRepository.workspaceId, workspaceId))
      .orderBy(asc(githubRepository.fullName)),
  );
  return rows.map(({ connectedAt, ...rest }) =>
    Object.assign(rest, { connectedAt: connectedAt.toISOString() }),
  );
}

async function existingProject(tx: Db, workspaceId: string, projectId: string) {
  const [row] = await tx
    .select({ id: project.id, name: project.name })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)));
  if (row === undefined) throw new DomainError("not_found");
  return row;
}

// El proyecto nuevo se llama como el repositorio; si ese nombre está cogido, `dueño/repo`.
async function newProject(tx: Db, workspaceId: string, fullName: string) {
  const names = [fullName.slice(fullName.indexOf("/") + 1), fullName.slice(0, PROJECT_NAME_MAX)];
  const taken = await tx
    .select({ name: project.name })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), inArray(project.name, names)));
  const name = names.find((candidate) => taken.every((row) => row.name !== candidate));
  if (name === undefined) throw new DomainError("already_exists");
  return insertProject(tx, workspaceId, name);
}

/** El proyecto que tenía este repositorio antes de que nos quitaran el permiso en GitHub. */
async function lostProject(tx: Db, workspaceId: string, githubId: number) {
  const [row] = await tx
    .select({ connectionId: githubRepository.id, id: project.id, name: project.name })
    .from(githubRepository)
    .innerJoin(
      project,
      and(
        eq(project.workspaceId, githubRepository.workspaceId),
        eq(project.id, githubRepository.projectId),
      ),
    )
    .where(
      and(
        eq(githubRepository.workspaceId, workspaceId),
        eq(githubRepository.githubId, githubId),
        eq(githubRepository.access, "removed"),
      ),
    );
  return row;
}

/**
 * Conecta un repositorio de la lista de la persona, con un proyecto suyo o con uno nuevo. Fuera de la
 * lista responde `not_found`: el id que manda el navegador no prueba nada. Uno que nos quitaron en
 * GitHub vuelve a su proyecto de antes, con su historial (ADR-057, K5).
 */
export async function connectRepository(
  db: Db,
  chooser: Chooser,
  {
    githubId,
    projectId,
    analyze,
  }: {
    githubId: number;
    projectId?: string | undefined;
    /** Deja pedido su primer análisis, en la misma transacción. */
    analyze: boolean;
  },
): Promise<ConnectionView> {
  const { workspaceId, userId } = chooser;
  try {
    return await withScope(db, chooser, async (tx) => {
      await lockWorkspace(tx, workspaceId);
      const [offer] = await tx
        .select({ installationId: githubOffer.installationId, fullName: githubOffer.fullName })
        .from(githubOffer)
        .where(and(isOffered(chooser), eq(githubOffer.githubId, githubId)));
      if (offer === undefined) throw new DomainError("not_found");
      const lost = await lostProject(tx, workspaceId, githubId);
      if (lost !== undefined && (projectId === undefined || projectId === lost.id)) {
        await tx.delete(githubRepository).where(eq(githubRepository.id, lost.connectionId));
      }
      const target =
        lost !== undefined && projectId === undefined
          ? lost
          : projectId === undefined
            ? await newProject(tx, workspaceId, offer.fullName)
            : await existingProject(tx, workspaceId, projectId);
      const [row] = await tx
        .insert(githubRepository)
        .values({ workspaceId, projectId: target.id, githubId, connectedBy: userId, ...offer })
        .returning({ id: githubRepository.id, createdAt: githubRepository.createdAt });
      if (analyze) await enqueueJob(tx, workspaceId, target.id);
      return {
        id: row!.id,
        githubId,
        fullName: offer.fullName,
        access: "ok",
        project: { id: target.id, name: target.name },
        connectedAt: row!.createdAt.toISOString(),
      };
    });
  } catch (error) {
    // El repositorio ya está conectado, o el proyecto ya tiene uno. Deshace también el proyecto nuevo.
    if (violatedConstraint(error)?.startsWith("github_repository_workspace_id_") === true) {
      throw new DomainError("already_exists");
    }
    throw error;
  }
}

/** Desconecta un repositorio. El proyecto y sus análisis se conservan. */
export async function disconnectRepository(
  db: Db,
  workspaceId: string,
  connectionId: string,
): Promise<void> {
  const deleted = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(githubRepository)
      .where(
        and(eq(githubRepository.workspaceId, workspaceId), eq(githubRepository.id, connectionId)),
      )
      .returning({ id: githubRepository.id }),
  );
  if (deleted.length === 0) throw new DomainError("not_found");
}
