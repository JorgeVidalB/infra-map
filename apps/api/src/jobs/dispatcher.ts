import { sha256Hex } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import { failJob, leaseJobs } from "../db/jobs.ts";
import type { JobEnd, JobLauncher, LaunchedJob } from "./launcher.ts";

// Reparte la cola (ADR-050, Q3 y Q7). La base es la única verdad: aquí solo se decide cuándo mirarla.
// Se mira al pedir un análisis, al terminar uno y, mientras quede alguno, cada pocos segundos. Sin
// trabajos no se consulta nada, para que la base de la nube pueda dormir.

const CHECK_MS = 10_000;

export interface Dispatcher {
  /** Mira la cola en cuanto pueda. No espera ni falla. */
  readonly wake: () => void;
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

  const run = async (job: LaunchedJob) => {
    let end: JobEnd = "exited";
    try {
      end = await launcher.run(job, closing.signal);
    } catch (error) {
      onError(error);
    }
    if (end === "launched") return;
    // Lo normal es que el proceso ya haya contado cómo acabó, y esto no cambie nada.
    const timedOut = end === "killed" && !closing.signal.aborted;
    const key = { jobId: job.jobId, secretHash: sha256Hex(job.secret) };
    try {
      await failJob(db, key, timedOut ? "timeout" : "internal", { retry: !timedOut });
    } catch (error) {
      // Lo recogerá el repaso cuando venza su plazo.
      onError(error);
    }
  };

  const check = async () => {
    let pending = true;
    try {
      const leased = await leaseJobs(db);
      ({ pending } = leased);
      for (const job of leased.jobs) {
        const done = run(job).then(() => {
          running.delete(done);
          wake();
        });
        running.add(done);
      }
    } catch (error) {
      onError(error);
    }
    clearTimeout(timer);
    // `unref`: no mantiene viva la API por sí solo.
    if (pending && !closing.signal.aborted) timer = setTimeout(wake, checkMs).unref();
  };

  function wake(): void {
    if (closing.signal.aborted) return;
    if (checking !== undefined) {
      again = true;
      return;
    }
    checking = check().then(() => {
      checking = undefined;
      if (again) {
        again = false;
        wake();
      }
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
