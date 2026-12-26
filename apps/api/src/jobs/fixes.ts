import type { FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { applyPatches, type Patch } from "@infra-map/override/patches";

import { sha256Hex } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import {
  claimFix,
  endFix,
  findFixTarget,
  type HeldFix,
  issueFixKey,
  pendingPlaces,
  releaseFix,
  startFix,
} from "../db/fixes.ts";
import type { Chooser } from "../db/github.ts";
import type { JobKey, LeasedJob } from "../db/jobs.ts";
import { disableEditing } from "../db/proposals.ts";
import type { FixError, FixFile } from "../db/schema.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_FIX_FILES } from "../domain/limits.ts";
import type { FixedFile, Fixer } from "../github/fixes.ts";
import { GithubError } from "../github/http.ts";
import type { JobEnd, JobLauncher } from "./launcher.ts";

// Prepara un arreglo (ADR-061): la API lee los archivos, un proceso aislado calcula los cambios y la API los
// comprueba y abre el PR. El proceso no recibe ningún permiso de GitHub.

/** Lo que recibe el proceso. */
export interface FixWork {
  readonly ruleId: FixableRuleId;
  readonly files: { readonly path: string; readonly text: string; readonly lines: number[] }[];
}

/** Lo que devuelve de cada archivo. No es de fiar: ha leído código ajeno. */
export interface FileChange {
  readonly path: string;
  readonly patches: readonly Patch[];
  readonly fixed: readonly number[];
}

export interface FixRunner {
  /** Comprueba el código, apunta el arreglo y lanza su proceso. Falla con `DomainError` o `GithubError`. */
  readonly start: (
    chooser: Chooser,
    projectId: string,
    request: { readonly analysisId: string; readonly ruleId: FixableRuleId },
  ) => Promise<void>;
  /** `unknown`: esa clave no es de un arreglo. `stopped`: no se puede seguir, y ya está apuntado. */
  readonly claim: (key: JobKey) => Promise<FixWork | "unknown" | "stopped">;
  /** Devuelve si la clave era de un arreglo. */
  readonly finish: (key: JobKey, changes: readonly FileChange[]) => Promise<boolean>;
  readonly fail: (key: JobKey, error: FixError) => Promise<boolean>;
  readonly issueKey: (id: string) => Promise<string | undefined>;
  /** Corta los procesos en curso; sus arreglos fallan. */
  readonly close: () => Promise<void>;
}

export interface FixRunnerOptions {
  readonly db: Db;
  readonly fixer: Fixer;
  readonly launcher: JobLauncher;
  /** En la nube la API no trabaja entre peticiones: hay que esperar a que el contenedor quede pedido. */
  readonly waitLaunch: boolean;
  readonly onError: (error: unknown) => void;
}

/** Aplica lo que dice el proceso a los archivos que se le dieron; lo que no cuadre queda a mano. */
export function applyChanges(
  files: readonly FixFile[],
  texts: ReadonlyMap<string, string>,
  changes: readonly FileChange[],
): { files: FixFile[]; changed: FixedFile[] } {
  const byPath = new Map(changes.map((change) => [change.path, change]));
  const changed: FixedFile[] = [];
  const result = files.map((file): FixFile => {
    const change = byPath.get(file.path);
    const text = file.blob === null ? undefined : texts.get(file.blob.sha);
    if (change === undefined || file.blob === null || text === undefined) return file;
    const fixed = file.lines.filter((line) => change.fixed.includes(line));
    const next = applyPatches(text, change.patches);
    if (fixed.length === 0 || next === undefined || next === text) return file;
    changed.push({ path: file.path, mode: file.blob.mode, text: next, lines: fixed });
    return { ...file, fixed };
  });
  return { files: result, changed };
}

export function createFixRunner({
  db,
  fixer,
  launcher,
  waitLaunch,
  onError,
}: FixRunnerOptions): FixRunner {
  const closing = new AbortController();
  const running = new Set<Promise<void>>();

  const fail: FixRunner["fail"] = async (key, error) => {
    const fix = await releaseFix(db, key);
    if (fix === undefined) return false;
    await endFix(db, fix, { error });
    return true;
  };

  /** Textos de los archivos que se van a tocar. */
  const readTexts = async ({ repo, files }: HeldFix) => {
    if (repo === undefined) return "editing_disabled";
    return fixer.read(
      repo,
      files.flatMap(({ blob }) => (blob === null ? [] : [blob.sha])),
    );
  };

  const run = async (job: LeasedJob) => {
    let end: JobEnd = "exited";
    try {
      end = await launcher.run(job, closing.signal);
    } catch (error) {
      onError(error);
    }
    if (end === "launched") return;
    const timedOut = end === "killed" && !closing.signal.aborted;
    try {
      // Lo normal es que ya haya contado cómo acabó, y esto no cambie nada.
      const key = { jobId: job.jobId, secretHash: sha256Hex(job.secret) };
      await fail(key, timedOut ? "timeout" : "internal");
    } catch (error) {
      onError(error);
    }
  };

  /** Lo que pasa al hablar con GitHub, como código. Lo demás es un fallo nuestro. */
  const errorOf = (error: unknown): FixError => {
    onError(error);
    return error instanceof GithubError ? "github" : "internal";
  };

  const propose = async (
    fix: HeldFix,
    changes: readonly FileChange[],
  ): Promise<Parameters<typeof endFix>[2]> => {
    const texts = await readTexts(fix);
    if (texts === "editing_disabled" || fix.repo === undefined) {
      return { error: "editing_disabled" };
    }
    const { files, changed } = applyChanges(fix.files, texts, changes);
    if (changed.length === 0) return { error: "nothing_to_fix" };
    const number = await fixer.propose(fix.repo, {
      id: fix.id,
      ruleId: fix.ruleId,
      commit: fix.commitSha,
      files: changed,
      pending: pendingPlaces(files),
    });
    return number === "editing_disabled" ? { error: number } : { number, files };
  };

  return {
    fail,
    issueKey: (id) => issueFixKey(db, id),

    start: async (chooser, projectId, request) => {
      const { workspaceId } = chooser;
      const { repo, mapCommit, places } = await findFixTarget(db, workspaceId, projectId, request);
      const paths = places.slice(0, MAX_FIX_FILES).map(({ path }) => path);
      const prepared = await fixer.prepare(repo, { mapCommit, paths });
      if (!prepared.ok) {
        if (prepared.problem === "editing_disabled") await disableEditing(db, workspaceId, repo);
        throw new DomainError(prepared.problem);
      }
      const { commit, blobs } = prepared;
      if (blobs.size === 0) throw new DomainError("nothing_to_fix");
      const job = await startFix(db, chooser, {
        projectId,
        ruleId: request.ruleId,
        commitSha: commit,
        files: places.map(({ path, lines }) => ({
          path,
          lines,
          fixed: [],
          blob: blobs.get(path) ?? null,
        })),
      });
      const done = run(job).finally(() => running.delete(done));
      running.add(done);
      if (waitLaunch) await done;
    },

    claim: async (key) => {
      const fix = await claimFix(db, key);
      if (fix === undefined) return "unknown";
      let error: FixError;
      try {
        const texts = await readTexts(fix);
        if (texts !== "editing_disabled") {
          return {
            ruleId: fix.ruleId,
            files: fix.files.flatMap(({ path, lines, blob }) => {
              const text = blob === null ? undefined : texts.get(blob.sha);
              return text === undefined ? [] : [{ path, text, lines: [...lines] }];
            }),
          };
        }
        error = texts;
      } catch (reason) {
        error = errorOf(reason);
      }
      await fail(key, error);
      return "stopped";
    },

    finish: async (key, changes) => {
      const fix = await releaseFix(db, key);
      if (fix === undefined) return false;
      try {
        await endFix(db, fix, await propose(fix, changes));
      } catch (error) {
        await endFix(db, fix, { error: errorOf(error) });
      }
      return true;
    },

    close: async () => {
      closing.abort();
      await Promise.all(running);
    },
  };
}
