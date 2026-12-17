import type {
  FastifyPluginAsyncTypebox,
  TypeBoxTypeProvider,
} from "@fastify/type-provider-typebox";
import type { FastifyReply } from "fastify";

import { bearerToken, hashToken } from "../auth/token.ts";
import { addAnalysis, listAnalyses, readGraph } from "../db/analyses.ts";
import type { Db } from "../db/database.ts";
import { createProject, getProject, listProjects } from "../db/projects.ts";
import type { TokenScope } from "../db/schema.ts";
import { findActiveToken, type TokenIdentity } from "../db/tokens.ts";
import { DomainError } from "../domain/errors.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { HttpError } from "../http-error.ts";
import {
  AnalysisList,
  AnalysisParams,
  CreateProjectBody,
  InvalidGraph,
  ListAnalysesQuery,
  Project,
  ProjectList,
  ProjectParams,
  UploadResult,
  WorkspaceParams,
} from "./schemas.ts";

// Rutas /v1/workspaces/:workspaceId/… (ADR-033, B3). El workspace va en la URL para cuando un
// usuario tenga varios; hoy debe coincidir con el del token o la respuesta es 404.

declare module "fastify" {
  interface FastifyRequest {
    identity: TokenIdentity | undefined;
  }
  interface FastifyContextConfig {
    scope?: TokenScope;
  }
}

export interface V1Options {
  readonly db: Db;
  readonly graphMaxBytes: number;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;

const SECURITY = [{ bearerAuth: [] }];

function identityOf(request: { identity: TokenIdentity | undefined }): TokenIdentity {
  if (request.identity === undefined) throw new HttpError(401);
  return request.identity;
}

export const v1Routes: FastifyPluginAsyncTypebox<V1Options> = async (
  app,
  { db, graphMaxBytes, rateLimit },
) => {
  const WRITE = {
    scope: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;
  const READ = {
    scope: "read",
    rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS },
  } as const;

  app.decorateRequest("identity", undefined);

  // Autenticación en `preParsing`: después del límite de peticiones (onRequest) y antes de leer el
  // cuerpo, para no aceptar 5 MiB de quien no tiene token.
  app.addHook("preParsing", async (request, reply, payload) => {
    const token = bearerToken(request.headers.authorization);
    const identity = token === undefined ? undefined : await findActiveToken(db, hashToken(token));
    if (identity === undefined) {
      reply.header("www-authenticate", 'Bearer realm="infra-map"');
      throw new HttpError(401);
    }
    // Un workspace ajeno (o un id mal formado) responde como si no existiera.
    const { workspaceId } = request.params as { workspaceId?: string };
    if (workspaceId !== identity.workspaceId) throw new DomainError("not_found");
    const scope = request.routeOptions.config.scope;
    if (scope !== undefined && !identity.scopes.includes(scope)) throw new HttpError(403);
    request.identity = identity;
    return payload;
  });

  app.post(
    "/projects",
    {
      config: WRITE,
      schema: {
        summary: "Crea un proyecto",
        security: SECURITY,
        params: WorkspaceParams,
        body: CreateProjectBody,
        response: { 201: Project },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      reply.status(201);
      return createProject(db, workspaceId, request.body.name);
    },
  );

  app.get(
    "/projects",
    {
      config: READ,
      schema: {
        summary: "Lista los proyectos del workspace",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: ProjectList },
      },
    },
    async (request) => ({ items: await listProjects(db, identityOf(request).workspaceId) }),
  );

  app.get(
    "/projects/:projectId",
    {
      config: READ,
      schema: {
        summary: "Lee un proyecto",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: Project },
      },
    },
    async (request) => getProject(db, identityOf(request).workspaceId, request.params.projectId),
  );

  app.get(
    "/projects/:projectId/analyses",
    {
      config: READ,
      schema: {
        summary: "Lista los análisis del proyecto, del más reciente al más antiguo (sin el grafo)",
        security: SECURITY,
        params: ProjectParams,
        querystring: ListAnalysesQuery,
        response: { 200: AnalysisList },
      },
    },
    async (request) => ({
      items: await listAnalyses(
        db,
        identityOf(request).workspaceId,
        request.params.projectId,
        request.query.limit ?? 50,
      ),
    }),
  );

  const sendGraph = async (
    request: { identity: TokenIdentity | undefined; headers: Record<string, unknown> },
    reply: FastifyReply,
    projectId: string,
    analysisId?: string,
  ) => {
    const stored = await readGraph(db, identityOf(request).workspaceId, projectId, analysisId);
    // Un análisis no cambia nunca: su id sirve de ETag.
    const etag = `"${stored.analysisId}"`;
    reply.header("etag", etag).header("cache-control", "private, no-cache");
    if (request.headers["if-none-match"] === etag) return reply.status(304).send();
    return reply.type("application/json; charset=utf-8").send(stored.text);
  };

  app.get(
    "/projects/:projectId/graph",
    {
      config: READ,
      schema: {
        summary: "Devuelve el graph.json del último análisis del proyecto",
        security: SECURITY,
        params: ProjectParams,
      },
    },
    async (request, reply) => sendGraph(request, reply, request.params.projectId),
  );

  app.get(
    "/projects/:projectId/analyses/:analysisId/graph",
    {
      config: READ,
      schema: {
        summary: "Devuelve el graph.json de un análisis",
        security: SECURITY,
        params: AnalysisParams,
      },
    },
    async (request, reply) =>
      sendGraph(request, reply, request.params.projectId, request.params.analysisId),
  );

  // La subida lee el cuerpo como texto: el SHA-256 se calcula sobre los bytes recibidos y el
  // validador del contrato hace el parseo (B4). El parser solo vive en este contexto.
  await app.register(async (scope) => {
    const upload = scope.withTypeProvider<TypeBoxTypeProvider>();
    upload.removeAllContentTypeParsers();
    upload.addContentTypeParser(
      "application/json",
      { parseAs: "string", bodyLimit: graphMaxBytes },
      (_request, body, done) => done(null, body),
    );

    upload.post(
      "/projects/:projectId/analyses",
      {
        bodyLimit: graphMaxBytes,
        config: WRITE,
        schema: {
          summary: "Sube un graph.json como nuevo análisis del proyecto",
          description:
            "El cuerpo es un graph.json (application/json). Si coincide con el último análisis " +
            "(mismo SHA-256), devuelve ese análisis con 200 y `duplicate: true`.",
          security: SECURITY,
          params: ProjectParams,
          response: { 200: UploadResult, 201: UploadResult, 422: InvalidGraph },
        },
      },
      async (request, reply) => {
        const { workspaceId } = identityOf(request);
        const ingested = ingestGraph(String(request.body), graphMaxBytes);
        if (!ingested.ok) {
          return reply
            .status(422)
            .send({ error: "invalid_graph" as const, issues: ingested.issues });
        }
        const result = await addAnalysis(db, workspaceId, request.params.projectId, ingested.graph);
        return reply.status(result.duplicate ? 200 : 201).send(result);
      },
    );
  });
};
