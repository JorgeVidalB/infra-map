import type {
  FastifyPluginAsyncTypebox,
  TypeBoxTypeProvider,
} from "@fastify/type-provider-typebox";
import type { FastifyRequest } from "fastify";

import { SECRET_PATTERN, sha256Hex } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import {
  claimJob,
  completeJob,
  failJob,
  issueJobKey,
  type JobKey,
  listJobs,
  noteLostAccess,
  requestAnalysis,
  startCommit,
} from "../db/jobs.ts";
import { DomainError } from "../domain/errors.ts";
import { ingestGraph } from "../domain/ingest.ts";
import type { VerifyIdentity } from "../google/identity.ts";
import type { RepositoryOpener } from "../github/repository.ts";
import { HttpError } from "../http-error.ts";
import type { Dispatcher } from "../jobs/dispatcher.ts";
import type { FixRunner } from "../jobs/fixes.ts";
import { identityOf } from "./identity.ts";
import {
  ClaimedJob,
  ClaimJobBody,
  FailJobBody,
  FixResultBody,
  isUuid,
  IssuedJobKey,
  JobList,
  JobParams,
  NoContent,
  ProjectParams,
  WorkspaceParams,
} from "./schemas.ts";

// Análisis en segundo plano (ADR-056): lo que ven las personas y lo que usa cada proceso.

const MINUTE_MS = 60_000;
const SECURITY = [{ bearerAuth: [] }, { cookieAuth: [] }];

interface RateLimit {
  readonly write: number;
  readonly read: number;
}

export interface JobRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no se puede pedir un análisis. */
  readonly dispatcher: Dispatcher | undefined;
  readonly rateLimit: RateLimit;
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const jobRoutes: FastifyPluginAsyncTypebox<JobRoutesOptions> = async (
  app,
  { db, dispatcher, rateLimit },
) => {
  app.get(
    "/jobs",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Estado del último análisis en segundo plano de cada proyecto",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: JobList },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      const items = await listJobs(db, identityOf(request).workspaceId);
      return { enabled: dispatcher !== undefined, items };
    },
  );

  if (dispatcher === undefined) return;
  app.post(
    "/projects/:projectId/jobs",
    {
      config: { permission: "write", rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Pide analizar el repositorio de GitHub del proyecto",
        description: "Si ya hay un análisis en curso, no añade otro. 404 si no tiene repositorio.",
        security: SECURITY,
        params: ProjectParams,
        response: { 202: NoContent },
      },
    },
    async (request, reply) => {
      await requestAnalysis(db, identityOf(request).workspaceId, request.params.projectId);
      await dispatcher.wake();
      return reply.status(202).send(null);
    },
  );
};

export interface WorkerRoutesOptions {
  readonly db: Db;
  readonly opener: RepositoryOpener;
  /** Análisis en la nube: comprueba la identidad de sus contenedores. En local no hay esa ruta. */
  readonly verifyIdentity?: VerifyIdentity | undefined;
  /** Al acabar un trabajo queda sitio para otro. */
  readonly dispatcher: Dispatcher;
  /** Arreglos de avisos (ADR-061): usan los mismos procesos. */
  readonly fixes?: FixRunner | undefined;
  readonly graphMaxBytes: number;
  readonly rateLimit: RateLimit;
}

/** El trabajo y la clave que trae un proceso. Sin una clave bien formada, 401. */
function keyOf(request: FastifyRequest): JobKey {
  const { jobId } = request.params as { jobId: string };
  const secret = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
  if (!SECRET_PATTERN.test(secret)) throw new HttpError(401);
  if (!isUuid(jobId)) throw new DomainError("not_found");
  return { jobId, secretHash: sha256Hex(secret) };
}

/**
 * Bajo /v1/jobs: lo que usa el proceso de cada análisis (ADR-050, Q4 y Q6). Su clave solo sirve para
 * ese trabajo y mientras corre. No sale en la documentación: no es para clientes.
 */
export const workerRoutes: FastifyPluginAsyncTypebox<WorkerRoutesOptions> = async (
  app,
  { db, opener, verifyIdentity, dispatcher, fixes, graphMaxBytes, rateLimit },
) => {
  const config = { rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } };
  if (verifyIdentity !== undefined) {
    await app.register(keyRoute, { db, verifyIdentity, fixes, config });
  }
  await app.register(processRoutes, { db, opener, dispatcher, fixes, graphMaxBytes, config });
};

type RouteConfig = { readonly rateLimit: { readonly max: number; readonly timeWindow: number } };

/** La clave de un trabajo, para quien demuestra ser un contenedor de análisis (ADR-058, P4). */
const keyRoute: FastifyPluginAsyncTypebox<{
  db: Db;
  verifyIdentity: VerifyIdentity;
  fixes: FixRunner | undefined;
  config: RouteConfig;
}> = async (app, { db, verifyIdentity, fixes, config }) => {
  app.post(
    "/:jobId/key",
    {
      config,
      schema: { hide: true, params: JobParams, response: { 200: IssuedJobKey } },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      const token = /^Bearer (\S{1,4096})$/.exec(request.headers.authorization ?? "")?.[1];
      if (token === undefined || !(await verifyIdentity(token))) throw new HttpError(401);
      const { jobId } = request.params;
      const secret = (await issueJobKey(db, jobId)) ?? (await fixes?.issueKey(jobId));
      if (secret === undefined) throw new DomainError("not_found");
      return { secret };
    },
  );
};

const processRoutes: FastifyPluginAsyncTypebox<{
  db: Db;
  opener: RepositoryOpener;
  dispatcher: Dispatcher;
  fixes: FixRunner | undefined;
  graphMaxBytes: number;
  config: RouteConfig;
}> = async (app, { db, opener, dispatcher, fixes, graphMaxBytes, config }) => {
  // Antes de leer el cuerpo, para no aceptar un mapa de quien no trae clave.
  app.addHook("preParsing", async (request, _reply, payload) => {
    keyOf(request);
    return payload;
  });
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.post(
    "/:jobId/claim",
    {
      config,
      schema: {
        hide: true,
        params: JobParams,
        body: ClaimJobBody,
        response: { 200: ClaimedJob, 204: NoContent },
      },
    },
    async (request, reply) => {
      const key = keyOf(request);
      const target = await claimJob(db, key);
      if (target === undefined) {
        const fix = (await fixes?.claim(key)) ?? "unknown";
        if (fix === "unknown") throw new DomainError("not_found");
        if (fix === "stopped") return reply.status(204).send(null);
        return reply.status(200).send({ fix });
      }
      const opened = await opener.open(target);
      if (!opened.ok) {
        request.log.warn({ problem: opened.problem }, "github no dejó leer el repositorio");
        const { problem } = opened;
        const lost = problem === "no_access" || problem === "suspended";
        await failJob(db, target, lost ? "no_access" : problem, { retry: problem === "github" });
        if (lost) {
          await noteLostAccess(db, target, problem === "suspended" ? "suspended" : "removed");
        }
        await dispatcher.wake();
        return reply.status(204).send(null);
      }
      const { token, fullName, commit } = opened;
      if (!(await startCommit(db, target, commit, request.body.schemaVersion))) {
        await opener.discard(token);
        await dispatcher.wake();
        return reply.status(204).send(null);
      }
      return reply.status(200).send({ token, fullName, commit });
    },
  );

  app.post(
    "/:jobId/failure",
    {
      config,
      schema: {
        hide: true,
        params: JobParams,
        body: FailJobBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { code } = request.body;
      // Solo se repite lo que puede salir bien la próxima vez.
      const key = keyOf(request);
      if (!(await failJob(db, key, code, { retry: code === "github" }))) {
        const error = code === "timeout" ? "timeout" : "internal";
        if ((await fixes?.fail(key, error)) === true) return reply.status(204).send(null);
        throw new DomainError("not_found");
      }
      await dispatcher.wake();
      return reply.status(204).send(null);
    },
  );

  if (fixes !== undefined) {
    app.post(
      "/:jobId/fix",
      {
        config,
        schema: {
          hide: true,
          params: JobParams,
          body: FixResultBody,
          response: { 204: NoContent },
        },
      },
      async (request, reply) => {
        if (!(await fixes.finish(keyOf(request), request.body.files))) {
          throw new DomainError("not_found");
        }
        return reply.status(204).send(null);
      },
    );
  }

  // Como la subida de la CLI (v1.ts): el cuerpo se lee como texto y lo comprueba el validador.
  await app.register(async (scope) => {
    const upload = scope.withTypeProvider<TypeBoxTypeProvider>();
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser(
      "application/json",
      { parseAs: "string", bodyLimit: graphMaxBytes },
      (_request, body, done) => done(null, body),
    );
    upload.post(
      "/:jobId/result",
      {
        bodyLimit: graphMaxBytes,
        config,
        schema: { hide: true, params: JobParams, response: { 204: NoContent } },
      },
      async (request, reply) => {
        const key = keyOf(request);
        const ingested = ingestGraph(String(request.body), graphMaxBytes);
        if (!ingested.ok) throw new HttpError(422);
        await completeJob(db, key, ingested.graph);
        await dispatcher.wake();
        return reply.status(204).send(null);
      },
    );
  });
};
