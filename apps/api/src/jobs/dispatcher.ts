import type { Db } from "../db/database.ts";
import { leaseJobs } from "../db/jobs.ts";
import type { JobLauncher } from "./launcher.ts";
import { runJob } from "./run-job.ts";

// Reparte la cola en esta máquina (ADR-050, Q3 y Q7); en la nube, `cloud-dispatcher.ts`. La base es la única verdad: aquí solo se decide cuándo mirarla.
// Se mira al pedir un análisis, al terminar uno y, mientras quede alguno, cada pocos segundos. Sin
// trabajos no se consulta nada, para que la base de la nube pueda dormir.

const CHECK_MS = 10_000;

export interface Dispatcher {
  /** Pide mirar la cola en cuanto se pueda. No falla. En la nube, espera a que quede pedido. */
  readonly wake: () => Promise<void>;
  /** Corta los procesos en curso; sus trabajos vuelven a la cola. */
  readonly close: () => Promise<void>;
}

export interface DispatcherOptions {
  readonly db: Db;
  readonly launcher: JobLauncher;
  /** Para el registro: un fallo de la base o al lanzar un proceso. */
  readonly onError: (error: unknown) => void;
  readonly checkMs?: number | undefined;
}

export function createDispatcher({
  db,
  launcher,
  onError,
  checkMs = CHECK_MS,
}: DispatcherOptions): Dispatcher {
  const closing = new AbortController();
  const running = new Set<Promise<void>>();
  let timer: NodeJS.Timeout | undefined;
  let checking: Promise<void> | undefined;
  let again = false;

  const check = async () => {
    let pending = true;
    try {
      const leased = await leaseJobs(db);
      ({ pending } = leased);
      for (const job of leased.jobs) {
        const done = runJob({ db, launcher, onError, signal: closing.signal }, job).then(() => {
          running.delete(done);
          return wake();
        });
        running.add(done);
      }
    } catch (error) {
      onError(error);
    }
    clearTimeout(timer);
    // `unref`: no mantiene viva la API por sí solo.
    if (pending && !closing.signal.aborted) timer = setTimeout(() => void wake(), checkMs).unref();
  };

  async function wake(): Promise<void> {
    if (closing.signal.aborted) return;
    if (checking !== undefined) {
      again = true;
      return;
    }
    checking = check().then(() => {
      checking = undefined;
      if (again) {
        again = false;
        return wake();
      }
      return undefined;
    });
  }

  return {
    wake,
    close: async () => {
      closing.abort();
      clearTimeout(timer);
      await checking;
      await Promise.all(running);
    },
  };
}
