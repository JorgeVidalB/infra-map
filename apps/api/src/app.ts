import { STATUS_CODES } from "node:http";

import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from "fastify";

import type { LoginProvider } from "./auth/provider.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db/database.ts";
import { DomainError } from "./domain/errors.ts";
import { READ_RATE_PER_MINUTE, WRITE_RATE_PER_MINUTE } from "./domain/limits.ts";
import { HttpError } from "./http-error.ts";
import { authRoutes } from "./routes/auth.ts";
import { healthRoutes } from "./routes/health.ts";
import { v1Routes } from "./routes/v1.ts";

// Límites de la API (ADR-032, A5). El de los grafos va en su ruta (ADR-033, B4).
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

const DEFAULT_RATE_LIMIT = { write: WRITE_RATE_PER_MINUTE, read: READ_RATE_PER_MINUTE };

function rateLimited(): HttpError {
  return new HttpError(429);
}

// Lo que se registra de cada petición. Sin la query: la vuelta del login lleva un código.
function loggedRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: request.url.replace(/\?.*$/s, ""),
    host: request.host,
    remoteAddress: request.ip,
  };
}

// CORS para la web (ADR-034, D4): solo lectura, sin cookies. La web manda el token en
// `Authorization` y `If-None-Match` para el ETag del grafo.
const CORS_MAX_AGE_SECONDS = 600;

export interface AppOptions {
  // Peticiones por minuto y por IP (ADR-033, B7). Los tests suben el límite.
  readonly rateLimit?: { readonly write: number; readonly read: number } | undefined;
  // Se llama antes de registrar las rutas, en el contexto raíz (por ejemplo, el generador de
  // OpenAPI, que tiene que ver todas las rutas).
  readonly beforeRoutes?: ((app: FastifyInstance) => void) | undefined;
  // Orígenes exactos que pueden leer la API desde un navegador; vacío, sin CORS (ADR-034, D4).
  readonly corsOrigins?: readonly string[] | undefined;
  // Proxies de confianza (ADR-035, E10); 0, no se lee `X-Forwarded-For`.
  readonly trustProxyHops?: number | undefined;
  // Login de personas (ADR-053); sin él no hay rutas /v1/auth y las cookies no se leen.
  readonly login?: { readonly provider: LoginProvider; readonly webOrigin: string } | undefined;
  // Destino del registro; la salida estándar por defecto (los tests lo leen).
  readonly logStream?: NodeJS.WritableStream | undefined;
  // Plazo de la comprobación de la base en `/ready` (los tests lo bajan).
  readonly readyTimeoutMs?: number | undefined;
}

export function buildApp(
  config: Pick<Config, "logLevel" | "graphMaxBytes">,
  db: Db,
  {
    beforeRoutes,
    rateLimit: rate = DEFAULT_RATE_LIMIT,
    corsOrigins = [],
    trustProxyHops = 0,
    readyTimeoutMs,
    login,
    logStream,
  }: AppOptions = {},
): FastifyInstance {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      ...(logStream === undefined ? {} : { stream: logStream }),
      // Las cabeceras no se registran por defecto; esto cubre cualquier serializador futuro.
      serializers: { req: loggedRequest },
      redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]'],
    },
    bodyLimit: BODY_LIMIT_BYTES,
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // Solo los saltos configurados (ADR-035, E10): con 0, no se confía en X-Forwarded-*.
    // `hop` cuenta desde la conexión directa: se confía en los `trustProxyHops` más cercanos.
    trustProxy:
      trustProxyHops > 0 ? (_address: string, hop: number) => hop < trustProxyHops : false,
  }).withTypeProvider<TypeBoxTypeProvider>();

  // Los errores nunca devuelven trazas ni citan la entrada (ADR-009): solo un código. Los del
  // dominio usan el suyo (`quota_exceeded`, `already_exists`…).
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = statusOf(error);
    if (status >= 500) request.log.error({ err: error }, "error interno");
    else request.log.info({ code: error.code, status }, "solicitud rechazada");
    const code = (error as unknown) instanceof DomainError ? error.code : errorCode(status);
    const body: ErrorBody = { error: code };
    return reply.status(status).send(body);
  });

  app.setNotFoundHandler((_request, reply) => {
    const body: ErrorBody = { error: errorCode(404) };
    return reply.status(404).send(body);
  });

  beforeRoutes?.(app);

  if (corsOrigins.length > 0) {
    app.register(cors, {
      // Comparación exacta con la lista; un origen que no está no recibe cabeceras CORS.
      origin: [...corsOrigins],
      methods: ["GET"],
      allowedHeaders: ["Authorization", "If-None-Match"],
      exposedHeaders: ["ETag"],
      credentials: false,
      maxAge: CORS_MAX_AGE_SECONDS,
      strictPreflight: true,
    });
  }

  // Límite de peticiones por IP (ADR-033, B7), en memoria: solo en las rutas que lo configuran.
  app.register(rateLimit, { global: false, errorResponseBuilder: rateLimited });

  app.register(healthRoutes, {
    db,
    readsPerMinute: rate.read,
    ...(readyTimeoutMs === undefined ? {} : { readyTimeoutMs }),
  });
  if (login !== undefined) {
    app.register(cookie);
    app.register(authRoutes, { prefix: "/v1/auth", db, ...login, rateLimit: rate });
  }
  app.register(v1Routes, {
    prefix: "/v1/workspaces/:workspaceId",
    db,
    graphMaxBytes: config.graphMaxBytes,
    rateLimit: rate,
    webOrigin: login?.webOrigin,
  });

  return app;
}
