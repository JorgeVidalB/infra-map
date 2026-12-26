import type { FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { and, asc, count, desc, eq, gt, isNull, lte, type SQL, sql } from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { DomainError } from "../domain/errors.ts";
import { FIX_STALE_MINUTES, MAX_PREPARING_FIXES } from "../domain/limits.ts";
import type { InstalledRepository } from "../github/installation.ts";
import { type Db, violatedConstraint } from "./database.ts";
import type { Chooser } from "./github.ts";
import type { JobKey, LeasedJob } from "./jobs.ts";
import {
  alertFix,
  analysisRun,
  appUser,
  type FixError,
  type FixFile,
  type FixState,
  githubRepository,
  type RepositoryCheck,
} from "./schema.ts";
import { withScope } from "./scope.ts";
import { linkNewPull } from "./task-pulls.ts";

// Arreglos de avisos por PR (ADR-061). Mientras se prepara, la fila es también el trabajo de su proceso.

/** Lugares de un aviso en un archivo. */
export interface FixPlace {
  readonly path: string;
  readonly lines: number[];
}

export interface FixView {
  readonly projectId: string;
  readonly ruleId: FixableRuleId;
  readonly state: FixState;
  readonly error: FixError | null;
  /** Dirección del PR; vacía si no hay. */
  readonly url: string | null;
  /** Lo que arregla el PR y lo que queda a mano; vacíos hasta que se abre. */
  readonly fixed: FixPlace[];
  readonly pending: FixPlace[];
  readonly checks: {
    readonly id: number;
    readonly name: string;
    readonly state: RepositoryCheck["state"];
    readonly at: string;
    readonly url: string;
  }[];
  /** Quién lo pidió; vacío si borró su cuenta. */
  readonly author: string | null;
  readonly createdAt: string;
  readonly checkedAt: string;
}

const sameProject = and(
  eq(githubRepository.workspaceId, alertFix.workspaceId),
  eq(githubRepository.projectId, alertFix.projectId),
);

const staleSince = sql`now() - make_interval(mins => ${FIX_STALE_MINUTES})`;

/** Lo que queda a mano de cada archivo. */
export const pendingPlaces = (files: readonly FixFile[]): FixPlace[] =>
  files
    .map(({ path, lines, fixed }) => ({
      path,
      lines: lines.filter((line) => !fixed.includes(line)),
    }))
    .filter(({ lines }) => lines.length > 0);

const fixedPlaces = (files: readonly FixFile[]): FixPlace[] =>
  files
    .filter(({ fixed }) => fixed.length > 0)
    .map(({ path, fixed }) => ({ path, lines: [...fixed] }));

/** El último arreglo de cada aviso de cada proyecto. */
export async function listFixes(db: Db, workspaceId: string): Promise<FixView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .selectDistinctOn([alertFix.projectId, alertFix.ruleId], {
        fix: alertFix,
        // Su proceso se perdió: por ejemplo, si se apagó el ordenador.
        lost: sql<boolean>`${alertFix.state} = 'preparing' and ${alertFix.createdAt} <= ${staleSince}`,
        fullName: githubRepository.fullName,
        author: sql<string | null>`coalesce(${appUser.name}, ${appUser.email})`,
      })
      .from(alertFix)
      .innerJoin(githubRepository, sameProject)
      .leftJoin(appUser, eq(appUser.id, alertFix.createdBy))
      .where(eq(alertFix.workspaceId, workspaceId))
      .orderBy(asc(alertFix.projectId), asc(alertFix.ruleId), desc(alertFix.createdAt)),
  );
  return rows.map(({ fix, lost, fullName, author }) => {
    const opened = fix.number !== null;
    return {
      projectId: fix.projectId,
      ruleId: fix.ruleId,
      state: lost ? "failed" : fix.state,
      error: lost ? "timeout" : fix.error,
      url: opened ? `https://github.com/${fullName}/pull/${fix.number}` : null,
      fixed: opened ? fixedPlaces(fix.files) : [],
      pending: opened ? pendingPlaces(fix.files) : [],
      checks: fix.checks.map(({ id, name, state, runId, at }) => ({
        id,
        name,
        state,
        at,
        url: `https://github.com/${fullName}/actions/runs/${runId}`,
      })),
      author,
      createdAt: fix.createdAt.toISOString(),
      checkedAt: fix.checkedAt.toISOString(),
    };
  });
}

export interface FixTarget {
  readonly repo: InstalledRepository;
  readonly mapCommit: string;
  /** Lugares del aviso en ese mapa, por ruta. */
  readonly places: FixPlace[];
}

/** Dónde está el aviso en el mapa que ve la persona. Los lugares salen de ahí, no de la petición. */
export async function findFixTarget(
  db: Db,
  workspaceId: string,
  projectId: string,
  { analysisId, ruleId }: { readonly analysisId: string; readonly ruleId: FixableRuleId },
): Promise<FixTarget> {
  const [row] = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        githubId: githubRepository.githubId,
        installationId: githubRepository.editorInstallationId,
        commitSha: analysisRun.commitSha,
        places: sql<{ path: string; line: number }[]>`(
          select coalesce(jsonb_agg(distinct jsonb_build_object(
            'path', finding->'location'->>'path', 'line', (finding->'location'->>'line')::int)), '[]')
          from jsonb_array_elements(${analysisRun.graph}->'findings') finding
          where finding->>'ruleId' = ${ruleId}
            and finding->>'severity' in ('warn', 'error')
            and finding->'location'->>'line' is not null)`,
      })
      .from(githubRepository)
      .innerJoin(
        analysisRun,
        and(
          eq(analysisRun.workspaceId, githubRepository.workspaceId),
          eq(analysisRun.projectId, githubRepository.projectId),
          eq(analysisRun.id, analysisId),
        ),
      )
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
          eq(githubRepository.access, "ok"),
        ),
      ),
  );
  if (row === undefined) throw new DomainError("not_found");
  const { githubId, installationId, commitSha } = row;
  if (installationId === null) throw new DomainError("editing_disabled");
  // Un mapa subido por la CLI no dice de qué commit es: no se puede saber si el código es el mismo.
  if (commitSha === null) throw new DomainError("map_outdated");
  const byPath = Map.groupBy(row.places, ({ path }) => path);
  const places = [...byPath]
    .map(([path, found]) => ({
      path,
      lines: found.map(({ line }) => line).toSorted((a, b) => a - b),
    }))
    .toSorted((a, b) => (a.path < b.path ? -1 : 1));
  if (places.length === 0) throw new DomainError("nothing_to_fix");
  return { repo: { githubId, installationId }, mapCommit: commitSha, places };
}

export interface FixDraft {
  readonly projectId: string;
  readonly ruleId: FixableRuleId;
  readonly commitSha: string;
  readonly files: readonly FixFile[];
}

/** Apunta el arreglo y crea la clave de su proceso. */
export async function startFix(
  db: Db,
  { workspaceId, userId }: Chooser,
  draft: FixDraft,
): Promise<LeasedJob> {
  const secret = randomSecret();
  const preparing = and(eq(alertFix.workspaceId, workspaceId), eq(alertFix.state, "preparing"));
  try {
    return await withScope(db, { workspaceId, userId }, async (tx) => {
      // Dos peticiones a la vez no pueden pasarse del límite.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`alert_fix ${workspaceId}`}))`);
      await tx
        .update(alertFix)
        .set({ state: "failed", error: "timeout", secretHash: null })
        .where(and(preparing, lte(alertFix.createdAt, staleSince)));
      const [running] = await tx.select({ value: count() }).from(alertFix).where(preparing);
      const [row] = await tx
        .insert(alertFix)
        .values({ workspaceId, createdBy: userId, secretHash: sha256Hex(secret), ...draft })
        .returning({ id: alertFix.id });
      // Después de guardarlo: si ya hay uno de este aviso, eso es lo que hay que decir.
      if ((running?.value ?? 0) >= MAX_PREPARING_FIXES) throw new DomainError("fix_busy");
      return { jobId: row!.id, secret };
    });
  } catch (error) {
    if (violatedConstraint(error) === "alert_fix_unfinished_key") {
      throw new DomainError("proposal_open");
    }
    throw error;
  }
}

/** El arreglo mientras lo prepara el proceso que tiene esa clave. */
const heldBy = ({ jobId, secretHash }: JobKey) =>
  and(
    eq(alertFix.id, jobId),
    eq(alertFix.secretHash, secretHash),
    eq(alertFix.state, "preparing"),
    gt(alertFix.createdAt, staleSince),
  );

/** Un arreglo en marcha, para quien trae su clave. */
export interface HeldFix {
  readonly id: string;
  readonly workspaceId: string;
  readonly ruleId: FixableRuleId;
  readonly commitSha: string;
  readonly files: readonly FixFile[];
  readonly repo: InstalledRepository | undefined;
}

/** Cambia el arreglo de quien trae esa clave y lo devuelve. Nada si no es suyo o no cumple `extra`. */
async function takeHeld(
  db: Db,
  key: JobKey,
  change: { claimedAt: SQL } | { secretHash: null },
  extra?: SQL,
): Promise<HeldFix | undefined> {
  // La clave es lo único que conoce el proceso: con ella se encuentra su workspace.
  const [found] = await withScope(db, { secretHash: key.secretHash }, (tx) =>
    tx.select({ workspaceId: alertFix.workspaceId }).from(alertFix).where(heldBy(key)),
  );
  if (found === undefined) return undefined;
  const { workspaceId } = found;
  return withScope(db, { workspaceId }, async (tx) => {
    const [fix] = await tx
      .update(alertFix)
      .set(change)
      .where(and(heldBy(key), extra))
      .returning();
    if (fix === undefined) return undefined;
    const [repo] = await tx
      .select({
        githubId: githubRepository.githubId,
        installationId: githubRepository.editorInstallationId,
      })
      .from(githubRepository)
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, fix.projectId),
          eq(githubRepository.access, "ok"),
        ),
      );
    const { id, ruleId, commitSha, files } = fix;
    const { githubId, installationId = null } = repo ?? {};
    return {
      id,
      workspaceId,
      ruleId,
      commitSha,
      files,
      repo:
        githubId === undefined || installationId === null
          ? undefined
          : { githubId, installationId },
    };
  });
}

/** Entrega el trabajo a su proceso, una sola vez. */
export const claimFix = (db: Db, key: JobKey) =>
  takeHeld(db, key, { claimedAt: sql`now()` }, isNull(alertFix.claimedAt));

/** El proceso trae su resultado, o acabó sin él: su clave deja de valer. */
export const releaseFix = (db: Db, key: JobKey) => takeHeld(db, key, { secretHash: null });

/** Da al contenedor de un arreglo su clave, como `issueJobKey`. */
export async function issueFixKey(db: Db, id: string): Promise<string | undefined> {
  const secret = randomSecret();
  const issued = await withScope(db, { queue: true }, (tx) =>
    tx
      .update(alertFix)
      .set({ secretHash: sha256Hex(secret) })
      .where(
        and(
          eq(alertFix.id, id),
          eq(alertFix.state, "preparing"),
          isNull(alertFix.claimedAt),
          gt(alertFix.createdAt, staleSince),
        ),
      )
      .returning({ id: alertFix.id }),
  );
  return issued.length === 0 ? undefined : secret;
}

/** Cómo acaba la preparación. */
export async function endFix(
  db: Db,
  { workspaceId, id }: Pick<HeldFix, "workspaceId" | "id">,
  result:
    | { readonly error: FixError }
    | { readonly number: number; readonly files: readonly FixFile[] },
): Promise<void> {
  await withScope(db, { workspaceId }, async (tx) => {
    const [ended] = await tx
      .update(alertFix)
      .set({
        ...result,
        state: "error" in result ? "failed" : "open",
        secretHash: null,
        checkedAt: sql`now()`,
      })
      .where(
        and(
          eq(alertFix.workspaceId, workspaceId),
          eq(alertFix.id, id),
          eq(alertFix.state, "preparing"),
        ),
      )
      .returning({ projectId: alertFix.projectId, ruleId: alertFix.ruleId });
    if (ended === undefined || "error" in result) return;
    const { projectId, ruleId } = ended;
    await linkNewPull(tx, { workspaceId, projectId }, { ruleId }, result.number);
  });
}

export interface OpenFix {
  readonly id: string;
  readonly number: number;
  readonly githubId: number;
  /** Instalación de la app que lee. */
  readonly installationId: number;
  /** La de la app que propone; vacía si se quitó después de crear el PR. */
  readonly editorInstallationId: number | null;
}

/** Los arreglos del proyecto con el PR abierto. */
export async function findOpenFixes(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<OpenFix[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        id: alertFix.id,
        number: alertFix.number,
        githubId: githubRepository.githubId,
        installationId: githubRepository.installationId,
        editorInstallationId: githubRepository.editorInstallationId,
      })
      .from(githubRepository)
      .leftJoin(alertFix, and(sameProject, eq(alertFix.state, "open")))
      .where(
        and(
          eq(githubRepository.workspaceId, workspaceId),
          eq(githubRepository.projectId, projectId),
          eq(githubRepository.access, "ok"),
        ),
      ),
  );
  if (rows.length === 0) throw new DomainError("not_found");
  return rows.flatMap(({ id, number, ...repo }) =>
    id === null || number === null ? [] : [{ id, number, ...repo }],
  );
}

export async function saveFix(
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
      .update(alertFix)
      .set({
        state: result.state,
        ...(result.checks === undefined ? {} : { checks: result.checks }),
        checkedAt: sql`now()`,
      })
      .where(
        and(eq(alertFix.workspaceId, workspaceId), eq(alertFix.id, id), eq(alertFix.state, "open")),
      ),
  );
}
