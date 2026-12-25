import type { Db } from "../db/database.ts";
import { leaseJobs, nextDispatch } from "../db/jobs.ts";
import type { CreateTask } from "../google/tasks.ts";
import type { Dispatcher } from "./dispatcher.ts";
import type { JobLauncher } from "./launcher.ts";
import { runJob } from "./run-job.ts";

// Reparto en la nube (ADR-058, P5). Cloud Run solo da procesador mientras se atiende una petición: cada
// reparto es una llamada de Cloud Tasks, y deja pedida la siguiente para cuando haga falta. Sin
// trabajos no hay llamadas, y la base duerme.

export const DISPATCH_PATH = "/v1/tasks/dispatch";
/** Para que el reloj de Google no llegue antes de la hora que apuntó la base. */
const MARGIN_MS = 2000;

export interface CloudDispatcher extends Dispatcher {
  /** Un reparto. Falla si la base o Cloud Tasks no responden: Cloud Tasks lo repite. */
  readonly dispatch: () => Promise<void>;
}

export interface CloudDispatcherOptions {
  readonly db: Db;
  readonly launcher: JobLauncher;
  readonly createTask: CreateTask;
  readonly onError: (error: unknown) => void;
}

export function createCloudDispatcher({
  db,
  launcher,
  createTask,
  onError,
}: CloudDispatcherOptions): CloudDispatcher {
  const { signal } = new AbortController();

  const wake = async () => {
    try {
      await createTask({ path: DISPATCH_PATH });
    } catch (error) {
      // El trabajo sigue en la cola: lo recoge el siguiente reparto o el repaso programado.
      onError(error);
    }
  };

  return {
    wake,
    dispatch: async () => {
      const { jobs } = await leaseJobs(db);
      await Promise.all(jobs.map((job) => runJob({ db, launcher, onError, signal }, job)));
      // Después de lanzar: uno que no arrancó ya está otra vez en la cola, con su espera.
      const nextAt = await nextDispatch(db);
      if (nextAt === undefined) return;
      const at = new Date(nextAt.getTime() + MARGIN_MS);
      // Varios repartos a la vez piden la misma hora: el nombre los junta.
      await createTask({ path: DISPATCH_PATH, at, name: `dispatch-${at.getTime()}` });
    },
    close: async () => {},
  };
}
