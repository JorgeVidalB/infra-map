import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";

import type { Db } from "../db/database.ts";
import { listWatched } from "../db/jobs.ts";
import type { VerifyIdentity } from "../google/identity.ts";
import type { CreateTask } from "../google/tasks.ts";
import { HttpError } from "../http-error.ts";
import { DISPATCH_PATH, type CloudDispatcher } from "../jobs/cloud-dispatcher.ts";
import type { Refresher } from "../jobs/refresher.ts";
import { NoContent, RefreshBody } from "./schemas.ts";

// Lo que en local hacen los temporizadores y en la nube piden Cloud Tasks y Cloud Scheduler (ADR-058,
// P5 y P6). Un error 5xx hace que Google lo repita.

export const REFRESH_PATH = "/v1/tasks/refresh";
/** Llamadas que se piden a la vez. */
const PARALLEL = 10;

export interface TaskRoutesOptions {
  readonly db: Db;
  readonly dispatcher: CloudDispatcher;
  readonly check: Refresher["check"];
  readonly createTask: CreateTask;
  /** Quién puede llamar: la cuenta de servicio de las tareas. */
  readonly verifyTask: VerifyIdentity;
}

/** Rutas completas. No salen en la documentación: solo las usa Google. */
export const taskRoutes: FastifyPluginAsyncTypebox<TaskRoutesOptions> = async (
  app,
  { db, dispatcher, check, createTask, verifyTask },
) => {
  // Antes de leer el cuerpo.
  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const token = /^Bearer (\S{1,4096})$/.exec(request.headers.authorization ?? "")?.[1];
    if (token === undefined || !(await verifyTask(token))) throw new HttpError(401);
  });

  app.post(
    DISPATCH_PATH,
    { schema: { hide: true, response: { 204: NoContent } } },
    async (_request, reply) => {
      await dispatcher.dispatch();
      return reply.status(204).send(null);
    },
  );

  app.post(
    REFRESH_PATH,
    { schema: { hide: true, body: RefreshBody, response: { 204: NoContent } } },
    async (request, reply) => {
      const { githubId, installationId } = request.body;
      if (githubId !== undefined) {
        await check({ githubId });
        return reply.status(204).send(null);
      }
      // Varios: una llamada por repositorio, para que ninguna sea larga.
      const watched = await listWatched(db, { installationId });
      const ids = [...new Set(watched.map((repo) => repo.githubId))].values();
      const next = async () => {
        for (const id of ids) {
          // oxlint-disable-next-line no-await-in-loop -- de una en una; en paralelo van las filas
          await createTask({ path: REFRESH_PATH, body: { githubId: id } });
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, next));
      // El repaso completo recoge también lo que se quedara en la cola sin nadie que lo reparta.
      if (installationId === undefined) await dispatcher.dispatch();
      return reply.status(204).send(null);
    },
  );
};
