import { STATUS_CODES } from "node:http";

import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";

import type { Config } from "./config.ts";
import { healthRoutes } from "./routes/health.ts";

// Límites de la API (ADR-032, A5). El de los grafos (6.2) irá en su ruta.
export const BODY_LIMIT_BYTES = 1024 * 1024;
const CONNECTION_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 30_000;

export interface ErrorBody {
  readonly error: string;
}

// "Payload Too Large" → "payload_too_large". Un código estable que no cita la entrada.
function errorCode(statusCode: number): string {
  const reason = STATUS_CODES[statusCode] ?? "Internal Server Error";
  return reason.toLowerCase().replaceAll(/[^a-z0-9]+/g, "_");
}

function statusOf(error: FastifyError): number {
  const status = error.statusCode;
  return status !== undefined && status >= 400 && status <= 599 ? status : 500;
}

export function buildApp(config: Config): FastifyInstance {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      // Las cabeceras no se registran por defecto; esto cubre cualquier serializador futuro.
      redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
    },
    bodyLimit: BODY_LIMIT_BYTES,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // Sin proxy delante hasta la 6.5: no se confía en X-Forwarded-*.
    trustProxy: false,
  }).withTypeProvider<TypeBoxTypeProvider>();

  // Los errores nunca devuelven trazas ni citan la entrada (ADR-009): solo un código por estado.
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = statusOf(error);
    if (status >= 500) request.log.error({ err: error }, "error interno");
    else request.log.info({ code: error.code, status }, "solicitud rechazada");
    const body: ErrorBody = { error: errorCode(status) };
    return reply.status(status).send(body);
  });

  app.setNotFoundHandler((_request, reply) => {
    const body: ErrorBody = { error: errorCode(404) };
    return reply.status(404).send(body);
  });

  app.register(healthRoutes);

  return app;
}
