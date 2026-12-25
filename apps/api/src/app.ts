import { STATUS_CODES } from "node:http";

import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from "fastify";

import { forwardedIp, gatewayCheck } from "./auth/gateway.ts";
import type { Config, GithubConfig, LoginConfig } from "./config.ts";
import type { Db } from "./db/database.ts";
import { DomainError } from "./domain/errors.ts";
import { READ_RATE_PER_MINUTE, WRITE_RATE_PER_MINUTE } from "./domain/limits.ts";
import { type GithubClient, githubClient } from "./github/client.ts";
import type { RepositoryOpener } from "./github/repository.ts";
import type { VerifyIdentity } from "./google/identity.ts";
import { HttpError } from "./http-error.ts";
import { createDispatcher } from "./jobs/dispatcher.ts";
import type { JobLauncher } from "./jobs/launcher.ts";
import { createRefresher } from "./jobs/refresher.ts";
import { authRoutes } from "./routes/auth.ts";
import { githubReturnRoutes } from "./routes/github.ts";
import { healthRoutes } from "./routes/health.ts";
import { workerRoutes } from "./routes/jobs.ts";
import { v1Routes } from "./routes/v1.ts";
import { webhookRoutes } from "./routes/webhook.ts";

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

// Lo que se registra de cada petición. Sin la query, por si algún día lleva datos.
function loggedRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: request.url.replace(/\?.*$/s, ""),
    host: request.host,
    remoteAddress: request.ip,
  };
}

/** Rutas que no pasan por el Worker: la sonda de Cloud Run y la comprobación tras el deploy. */
const PROBES = new Set(["/health", "/ready"]);

/** Los contenedores de análisis tampoco: traen su identidad o la clave de su trabajo (ADR-058, P4). */
function isDirect(route: string | undefined): boolean {
  return route !== undefined && (PROBES.has(route) || route.startsWith("/v1/jobs/"));
}

export interface JobsOptions {
  readonly opener: RepositoryOpener;
  readonly launcher: JobLauncher;
  /** Con un lanzador de la nube, quién puede pedir la clave de un trabajo. */
  readonly verifyIdentity?: VerifyIdentity | undefined;
  /** Cada cuánto se busca código nuevo (ADR-057); sin valor o con 0, nunca. */
  readonly refreshMs?: number | undefined;
}

export interface AppOptions {
  // Peticiones por minuto y por IP (ADR-033, B7). Los tests suben el límite.
  readonly rateLimit?: { readonly write: number; readonly read: number } | undefined;
  // Se llama antes de registrar las rutas, en el contexto raíz (por ejemplo, el generador de
  // OpenAPI, que tiene que ver todas las rutas).
  readonly beforeRoutes?: ((app: FastifyInstance) => void) | undefined;
  // Proxies de confianza (ADR-035, E10); 0, no se lee `X-Forwarded-For`.
  readonly trustProxyHops?: number | undefined;
  // Claves del Worker de la web (ADR-058, P2); sin ellas, la API atiende a cualquiera (en local).
  readonly gatewayKeys?: readonly string[] | undefined;
  // Login de personas (ADR-054); sin él no hay rutas /v1/auth y las cookies no se leen.
  readonly login?: LoginConfig | undefined;
  // GitHub App (ADR-055); necesita el login. Los tests pasan un cliente simulado.
  readonly github?: GithubConfig | GithubClient | undefined;
  // Firma de los avisos de GitHub (ADR-057); necesita `jobs`. Sin ella, la ruta no existe.
  readonly webhookSecret?: string | undefined;
  // Análisis en segundo plano (ADR-056); necesita GitHub.
  readonly jobs?: JobsOptions | undefined;
  // Destino del registro; la salida estándar por defecto (los tests lo leen).
  readonly logStream?: NodeJS.WritableStream | undefined;
  // Plazo de la comprobación de la base en `/ready` (los tests lo bajan).
  readonly readyTimeoutMs?: number | undefined;
}

/** Vuelta de GitHub: la ruta de la API vista desde la web, que la sirve bajo `/api`. */
function toGithubClient(github: GithubConfig | GithubClient, webOrigin: string): GithubClient {
  if ("listRepositories" in github) return github;
  return githubClient({ ...github, redirectUri: `${webOrigin}/api/v1/github/callback` });
}

export function buildApp(
  config: Pick<Config, "logLevel" | "graphMaxBytes">,
  db: Db,
  {
    beforeRoutes,
    rateLimit: rate = DEFAULT_RATE_LIMIT,
    trustProxyHops = 0,
    gatewayKeys = [],
    readyTimeoutMs,
    login,
    github: githubOption,
    webhookSecret,
    jobs,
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

  app.decorateRequest("gatewayIp", "");
  if (gatewayKeys.length > 0) {
    const fromGateway = gatewayCheck(gatewayKeys);
    app.addHook("onRequest", async (request) => {
      if (isDirect(request.routeOptions.url)) return;
      // 404 y no 401: quien llega directo no aprende que hay una puerta.
      if (!fromGateway(request)) throw new HttpError(404);
      request.gatewayIp = forwardedIp(request);
    });
  }

  // Límite de peticiones por IP (ADR-033, B7), en memoria: solo en las rutas que lo configuran.
  app.register(rateLimit, {
    global: false,
    errorResponseBuilder: rateLimited,
    keyGenerator: (request) => request.gatewayIp || request.ip,
  });

  app.register(healthRoutes, {
    db,
    readsPerMinute: rate.read,
    ...(readyTimeoutMs === undefined ? {} : { readyTimeoutMs }),
  });
  const github =
    login === undefined || githubOption === undefined
      ? undefined
      : toGithubClient(githubOption, login.webOrigin);
  if (login !== undefined) {
    app.register(cookie);
    app.register(authRoutes, { prefix: "/v1/auth", db, ...login, rateLimit: rate });
    if (github !== undefined) {
      app.register(githubReturnRoutes, {
        prefix: "/v1/github",
        db,
        github,
        ...login,
        rateLimit: rate,
      });
    }
  }
  const dispatcher =
    github === undefined || jobs === undefined
      ? undefined
      : createDispatcher({
          db,
          launcher: jobs.launcher,
          onError: (err) => app.log.error({ err }, "fallo en la cola de análisis"),
        });
  if (dispatcher !== undefined && jobs !== undefined) {
    app.register(workerRoutes, {
      prefix: "/v1/jobs",
      db,
      opener: jobs.opener,
      verifyIdentity: jobs.verifyIdentity,
      graphMaxBytes: config.graphMaxBytes,
      rateLimit: rate,
    });
    // Con la API ya escuchando: los procesos la necesitan. Recoge lo que quedó a medias.
    app.addHook("onListen", async () => dispatcher.wake());
    // `preClose` va antes de cerrar la base, donde se apunta que los trabajos vuelven a la cola.
    app.addHook("preClose", dispatcher.close);
    const { refreshMs = 0 } = jobs;
    const refresher = createRefresher({
      db,
      opener: jobs.opener,
      dispatcher,
      everyMs: refreshMs,
      onError: (err) => app.log.error({ err }, "fallo al buscar código nuevo"),
    });
    if (refreshMs > 0) app.addHook("onListen", async () => refresher.start());
    app.addHook("preClose", async () => refresher.close());
    if (webhookSecret !== undefined) {
      app.register(webhookRoutes, {
        prefix: "/v1/github",
        secret: webhookSecret,
        check: refresher.check,
      });
    }
  }
  app.register(v1Routes, {
    prefix: "/v1/workspaces/:workspaceId",
    db,
    graphMaxBytes: config.graphMaxBytes,
    rateLimit: rate,
    webOrigin: login?.webOrigin,
    github,
    dispatcher,
  });

  return app;
}
