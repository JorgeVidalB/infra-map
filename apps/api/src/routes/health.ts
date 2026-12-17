import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "typebox";

// Liveness (ADR-032, A3): solo dice que el proceso responde. No consulta la base de datos ni
// expone versión o entorno. La comprobación con la base (`GET /ready`) llega en la 6.5.
const HealthResponse = Type.Object({ status: Type.Literal("ok") }, { additionalProperties: false });

export const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get("/health", { schema: { response: { 200: HealthResponse } } }, async () => ({
    status: "ok" as const,
  }));
};
