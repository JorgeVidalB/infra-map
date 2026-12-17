import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { sql } from "drizzle-orm";
import { Type } from "typebox";

import type { Db } from "../db/database.ts";

const HealthResponse = Type.Object({ status: Type.Literal("ok") }, { additionalProperties: false });
const Unavailable = Type.Object(
  { error: Type.Literal("service_unavailable") },
  { additionalProperties: false },
);

export const DEFAULT_READY_TIMEOUT_MS = 5000;
const MINUTE_MS = 60_000;

export interface HealthOptions {
  db: Db;
  /** Límite por IP de `/ready`, que consulta la base: el mismo que las lecturas (ADR-033, B7). */
  readsPerMinute: number;
  readyTimeoutMs?: number;
}

/** `true` si la base responde a `select 1` antes del plazo. Nunca lanza. */
async function databaseReady(db: Db, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const query = db.execute(sql`select 1`).then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([query, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const healthRoutes: FastifyPluginAsyncTypebox<HealthOptions> = async (
  app,
  { db, readsPerMinute, readyTimeoutMs = DEFAULT_READY_TIMEOUT_MS },
) => {
  // Liveness (ADR-032, A3): solo dice que el proceso responde. No consulta la base de datos ni
  // expone versión o entorno. La sonda de arranque de Cloud Run usa esta (ADR-035, E9).
  app.get("/health", { schema: { response: { 200: HealthResponse } } }, async () => ({
    status: "ok" as const,
  }));

  // Readiness (ADR-035, E9): la base responde. Para la prueba tras el deploy; un fallo no dice por
  // qué (503 sin detalles).
  app.get(
    "/ready",
    {
      config: { rateLimit: { max: readsPerMinute, timeWindow: MINUTE_MS } },
      schema: { response: { 200: HealthResponse, 503: Unavailable } },
    },
    async (request, reply) => {
      if (await databaseReady(db, readyTimeoutMs)) return { status: "ok" as const };
      request.log.warn("la base de datos no responde");
      return reply.status(503).send({ error: "service_unavailable" as const });
    },
  );
};
