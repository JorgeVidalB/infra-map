import type { Db } from "../db/database.ts";
import {
  listWatched,
  noteCommit,
  noteLostAccess,
  type WatchedRepository,
  type WatchFilter,
} from "../db/jobs.ts";
import type { ChecksReader } from "../github/checks.ts";
import type { RepositoryOpener } from "../github/repository.ts";
import { updateChecks } from "./checks.ts";
import type { Dispatcher } from "./dispatcher.ts";

// Repaso de los repositorios conectados (ADR-057, K1): pregunta a GitHub por su último commit y deja
// en la cola los que cambiaron. No lanza ningún proceso para saberlo. En local es la única vía; en la
// nube recoge los avisos de GitHub que se pierdan. De paso lee sus comprobaciones (ADR-059).

/** Repositorios por los que se pregunta a la vez. */
const PARALLEL = 4;

export interface Refresher {
  /** Repasa ahora y, después, cada cierto tiempo. */
  readonly start: () => void;
  /** Pregunta ahora solo por algunos: los de un aviso de GitHub. No falla. */
  readonly check: (filter: WatchFilter) => Promise<void>;
  readonly close: () => void;
}

export interface RefresherOptions {
  readonly db: Db;
  readonly opener: RepositoryOpener;
  /** Sin él, no se leen las comprobaciones. */
  readonly checks?: ChecksReader | undefined;
  readonly dispatcher: Dispatcher;
  readonly everyMs: number;
  /** Para el registro: un fallo de la base o de GitHub. */
  readonly onError: (error: unknown) => void;
}

export function createRefresher({
  db,
  opener,
  checks,
  dispatcher,
  everyMs,
  onError,
}: RefresherOptions): Refresher {
  let timer: NodeJS.Timeout | undefined;
  let closed = false;

  const checkOne = async (repo: WatchedRepository) => {
    const opened = await opener.open(repo);
    if (!opened.ok) {
      const { problem } = opened;
      if (closed || problem === "empty" || problem === "github") return;
      await noteLostAccess(db, repo, problem === "suspended" ? "suspended" : "removed");
      return;
    }
    await opener.discard(opened.token);
    // Al cerrar no se espera a GitHub, y la base puede estar ya cerrada.
    if (!closed && (await noteCommit(db, repo, opened.commit))) await dispatcher.wake();
    if (!closed && checks !== undefined) await updateChecks(db, checks, repo);
  };

  const checkAll = async (filter?: WatchFilter) => {
    const pending = (await listWatched(db, filter)).values();
    const next = async () => {
      for (const repo of pending) {
        if (closed) return;
        try {
          // oxlint-disable-next-line no-await-in-loop -- de uno en uno; en paralelo van las filas
          await checkOne(repo);
        } catch (error) {
          // El fallo de uno no deja a los demás sin repasar.
          if (!closed) onError(error);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, next));
  };

  const check = async (filter?: WatchFilter) => {
    try {
      await checkAll(filter);
    } catch (error) {
      if (!closed) onError(error);
    }
  };

  const start = () => {
    void check().then(() => {
      // `unref`: no mantiene viva la API por sí solo.
      if (!closed) timer = setTimeout(start, everyMs).unref();
    });
  };

  return {
    start,
    check,
    close: () => {
      closed = true;
      clearTimeout(timer);
    },
  };
}
