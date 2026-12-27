import { STATUS_CODES } from "node:http";

import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import Fastify, { type FastifyError, type FastifyInstance, type FastifyRequest } from "fastify";

import { forwardedIp, gatewayCheck } from "./auth/gateway.ts";
import type { Config, GithubConfig, LoginConfig } from "./config.ts";
import type { Db } from "./db/database.ts";
import { replaceOffers } from "./db/github.ts";
import { allowEditing } from "./db/proposals.ts";
import { DomainError } from "./domain/errors.ts";
import { READ_RATE_PER_MINUTE, WRITE_RATE_PER_MINUTE } from "./domain/limits.ts";
import { type GithubClient, githubClient } from "./github/client.ts";
import type { Fixer } from "./github/fixes.ts";
import type { PieceCreator } from "./github/pieces.ts";
import type { ProjectStarter } from "./github/starter.ts";
import type { PullReader } from "./github/pulls.ts";
import type { Proposer } from "./github/proposals.ts";
import type { ChecksReader } from "./github/checks.ts";
import type { RepositoryOpener } from "./github/repository.ts";
import type { VerifyIdentity } from "./google/identity.ts";
import { HttpError } from "./http-error.ts";
import type { CreateTask } from "./google/tasks.ts";
import { createCloudDispatcher } from "./jobs/cloud-dispatcher.ts";
import { createDispatcher, type Dispatcher } from "./jobs/dispatcher.ts";
import { REFRESH_PATH, taskRoutes } from "./routes/tasks.ts";
import { createFixRunner, type FixRunner } from "./jobs/fixes.ts";
import type { JobLauncher } from "./jobs/launcher.ts";
import { createRefresher } from "./jobs/refresher.ts";
import { authRoutes } from "./routes/auth.ts";
import { githubReturnRoutes } from "./routes/github.ts";
import { healthRoutes } from "./routes/health.ts";
import { workerRoutes } from "./routes/jobs.ts";
import { v1Routes } from "./routes/v1.ts";
import { workspacesRoutes } from "./routes/workspaces.ts";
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

/** Tampoco los análisis ni las tareas de Google: traen su identidad o la clave de su trabajo (ADR-058). */
const DIRECT = ["/v1/jobs/", "/v1/tasks/"];

function isDirect(route: string | undefined): boolean {
  return (
    route !== undefined && (PROBES.has(route) || DIRECT.some((prefix) => route.startsWith(prefix)))
  );
}

/** Sustituye a los temporizadores en Cloud Run, que no trabaja entre peticiones (ADR-058, P5 y P6). */
export interface CloudTasksOptions {
  readonly createTask: CreateTask;
  readonly verifyTask: VerifyIdentity;
}

export interface JobsOptions {
  readonly opener: RepositoryOpener;
  /** Lee las comprobaciones de GitHub Actions (ADR-059); sin él, no se muestran. */
  readonly checks?: ChecksReader | undefined;
  readonly launcher: JobLauncher;
  /** Con un lanzador de la nube, quién puede pedir la clave de un trabajo. */
  readonly verifyIdentity?: VerifyIdentity | undefined;
  /** En la nube, quién avisa de cuándo trabajar; sin él, los temporizadores de este proceso. */
  readonly tasks?: CloudTasksOptions | undefined;
  /** Cada cuánto se busca código nuevo (ADR-057); sin valor o con 0, nunca. En la nube no se usa. */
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
  // GitHub App que propone cambios (ADR-060); necesita la otra.
  readonly editor?:
    | {
        readonly client: GithubConfig | GithubClient;
        readonly proposer: Proposer;
        /** Arregla avisos (ADR-061); necesita también `jobs`. */
        readonly fixer?: Fixer | undefined;
        /** Añade piezas nuevas (ADR-062). */
        readonly pieces?: PieceCreator | undefined;
        /** Llena repositorios vacíos (ADR-063). */
        readonly starter?: ProjectStarter | undefined;
        /** Sin él, una tarea no se puede enlazar con un PR (ADR-064). */
        readonly pulls?: PullReader | undefined;
      }
    | undefined;
  // Firma de los avisos de GitHub (ADR-057); necesita `jobs`. Sin ella, la ruta no existe.
  readonly webhookSecret?: string | undefined;
  // Análisis en segundo plano (ADR-056); necesita GitHub.
  readonly jobs?: JobsOptions | undefined;
  // Destino del registro; la salida estándar por defecto (los tests lo leen).
  readonly logStream?: NodeJS.WritableStream | undefined;
  // Plazo de la comprobación de la base en `/ready` (los tests lo bajan).
  readonly readyTimeoutMs?: number | undefined;
}

const GITHUB_PREFIX = "/v1/github";
const EDITOR_PREFIX = "/v1/github/edits";

/** Vuelta de GitHub: la ruta de la API vista desde la web, que la sirve bajo `/api`. */
function toGithubClient(
  github: GithubConfig | GithubClient,
  webOrigin: string,
  prefix: string,
): GithubClient {
  if ("listRepositories" in github) return github;
  return githubClient({ ...github, redirectUri: `${webOrigin}/api${prefix}/callback` });
}

interface JobsContext {
  readonly graphMaxBytes: number;
  readonly rateLimit: { readonly write: number; readonly read: number };
  readonly webhookSecret: string | undefined;
  readonly fixer: Fixer | undefined;
}

interface RegisteredJobs {
  readonly dispatcher: Dispatcher;
  readonly fixes: { readonly runner: FixRunner; readonly fixer: Fixer } | undefined;
}

/** Cola, repaso, arreglos y avisos de GitHub. En local van con temporizadores; en la nube, con tareas. */
function registerJobs(
  app: FastifyInstance,
  db: Db,
  { opener, checks, launcher, verifyIdentity, tasks, refreshMs = 0 }: JobsOptions,
  { graphMaxBytes, rateLimit: rate, webhookSecret, fixer }: JobsContext,
): RegisteredJobs {
  const onError = (err: unknown) => app.log.error({ err }, "fallo en la cola de análisis");
  const cloud =
    tasks === undefined
      ? undefined
      : createCloudDispatcher({ db, launcher, onError, createTask: tasks.createTask });
  const dispatcher = cloud ?? createDispatcher({ db, launcher, onError });
  const refresher = createRefresher({
    db,
    opener,
    checks,
    dispatcher,
    everyMs: refreshMs,
    onError: (err) => app.log.error({ err }, "fallo al buscar código nuevo"),
  });
  // `preClose` va antes de cerrar la base, donde se apunta que los trabajos vuelven a la cola.
  app.addHook("preClose", dispatcher.close);
  app.addHook("preClose", async () => refresher.close());

  const runner =
    fixer === undefined
      ? undefined
      : createFixRunner({
          db,
          fixer,
          launcher,
          waitLaunch: cloud !== undefined,
          onError: (err) => app.log.error({ err }, "fallo al arreglar un aviso"),
        });
  if (runner !== undefined) app.addHook("preClose", runner.close);

  let { check } = refresher;
  if (cloud === undefined || tasks === undefined) {
    // Con la API ya escuchando: los procesos la necesitan. Recoge lo que quedó a medias.
    app.addHook("onListen", dispatcher.wake);
    if (refreshMs > 0) app.addHook("onListen", async () => refresher.start());
  } else {
    app.register(taskRoutes, { db, dispatcher: cloud, check, ...tasks });
    check = (filter) => tasks.createTask({ path: REFRESH_PATH, body: filter });
  }
  app.register(workerRoutes, {
    prefix: "/v1/jobs",
    db,
    opener,
    verifyIdentity,
    dispatcher,
    fixes: runner,
    graphMaxBytes,
    rateLimit: rate,
  });
  if (webhookSecret !== undefined) {
    app.register(webhookRoutes, { prefix: "/v1/github", secret: webhookSecret, check });
  }
  return {
    dispatcher,
    fixes: runner === undefined || fixer === undefined ? undefined : { runner, fixer },
  };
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
    editor: editorOption,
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
      : toGithubClient(githubOption, login.webOrigin, GITHUB_PREFIX);
  const editor =
    login === undefined || github === undefined || editorOption === undefined
      ? undefined
      : {
          client: toGithubClient(editorOption.client, login.webOrigin, EDITOR_PREFIX),
          proposer: editorOption.proposer,
          pieces: editorOption.pieces,
          starter: editorOption.starter,
          pulls: editorOption.pulls,
        };
  if (login !== undefined) {
    app.register(cookie);
    app.register(authRoutes, { prefix: "/v1/auth", db, ...login, rateLimit: rate });
    app.register(workspacesRoutes, { prefix: "/v1/me/workspaces", db, ...login, rateLimit: rate });
    if (github !== undefined) {
      app.register(githubReturnRoutes, {
        prefix: GITHUB_PREFIX,
        db,
        github,
        save: (chooser, repositories) => replaceOffers(db, chooser, repositories),
        param: "github",
        ...login,
        rateLimit: rate,
      });
    }
    if (editor !== undefined) {
      app.register(githubReturnRoutes, {
        prefix: EDITOR_PREFIX,
        db,
        github: editor.client,
        save: (chooser, repositories) => allowEditing(db, chooser, repositories),
        param: "cambios",
        ...login,
        rateLimit: rate,
      });
    }
  }
  const registered =
    github === undefined || jobs === undefined
      ? undefined
      : registerJobs(app, db, jobs, {
          graphMaxBytes: config.graphMaxBytes,
          rateLimit: rate,
          webhookSecret,
          fixer: editor === undefined ? undefined : editorOption?.fixer,
        });
  app.register(v1Routes, {
    prefix: "/v1/workspaces/:workspaceId",
    db,
    graphMaxBytes: config.graphMaxBytes,
    rateLimit: rate,
    webOrigin: login?.webOrigin,
    github,
    editor,
    dispatcher: registered?.dispatcher,
    fixes: registered?.fixes,
    checks: github === undefined ? undefined : jobs?.checks,
  });

  return app;
}
