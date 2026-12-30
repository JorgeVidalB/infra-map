import type {
  FastifyPluginAsyncTypebox,
  TypeBoxTypeProvider,
} from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import { readSession } from "../auth/cookies.ts";
import { requireSameOrigin } from "../auth/same-origin.ts";
import { bearerToken, hashToken } from "../auth/token.ts";
import { addAnalysis, listAnalyses, readGraph } from "../db/analyses.ts";
import type { Db } from "../db/database.ts";
import { createProject, getProject, listProjects } from "../db/projects.ts";
import { resumeSession } from "../db/sessions.ts";
import { findActiveToken } from "../db/tokens.ts";
import { findRole } from "../db/users.ts";
import { DomainError } from "../domain/errors.ts";
import { ingestGraph } from "../domain/ingest.ts";
import type { ChecksReader } from "../github/checks.ts";
import type { GithubClient } from "../github/client.ts";
import type { Fixer } from "../github/fixes.ts";
import type { PieceCreator } from "../github/pieces.ts";
import type { ProjectStarter } from "../github/starter.ts";
import type { PullReader } from "../github/pulls.ts";
import type { Proposer } from "../github/proposals.ts";
import { HttpError } from "../http-error.ts";
import type { Dispatcher } from "../jobs/dispatcher.ts";
import type { FixRunner } from "../jobs/fixes.ts";
import { checkRoutes } from "./checks.ts";
import { deliveryRoutes } from "./deliveries.ts";
import { reviewRoutes } from "./reviews.ts";
import { handoverRoutes } from "./handover.ts";
import { fixRoutes } from "./fixes.ts";
import { githubRoutes } from "./github.ts";
import { type Identity, identityOf, ROLE_PERMISSIONS } from "./identity.ts";
import { jobRoutes } from "./jobs.ts";
import { manageRoutes } from "./manage.ts";
import { pieceRoutes } from "./pieces.ts";
import { projectTaskRoutes } from "./project-tasks.ts";
import { proposalRoutes } from "./proposals.ts";
import {
  isUuid,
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
import { startRoutes } from "./start.ts";

// Rutas /v1/workspaces/:workspaceId/… (ADR-033, B3). El workspace va en la URL para cuando un
// usuario tenga varios. Se entra con un token `im_…` de ese workspace (CLI y CI) o con la sesión de
// un miembro (web, ADR-053); si no corresponde, la respuesta es 404.

/** La app que propone cambios: confirmar quién la activa y usarla. */
export interface Editor {
  readonly client: GithubClient;
  readonly proposer: Proposer;
  /** Sin él no se añaden piezas (ADR-062). */
  readonly pieces: PieceCreator | undefined;
  /** Sin él no se crean proyectos desde cero (ADR-063). */
  readonly starter: ProjectStarter | undefined;
  /** Pregunta cómo están los PR de las tareas. */
  readonly pulls: PullReader | undefined;
}

export interface V1Options {
  readonly db: Db;
  readonly graphMaxBytes: number;
  /** Origen de la web; sin él no hay login y las cookies no cuentan. */
  readonly webOrigin?: string | undefined;
  /** Sin él no se pueden conectar repositorios de GitHub. */
  readonly github?: GithubClient | undefined;
  /** Sin él no se pueden proponer cambios (ADR-060). */
  readonly editor?: Editor | undefined;
  /** Sin él no se analiza en segundo plano. */
  readonly dispatcher?: Dispatcher | undefined;
  /** Sin él no se leen las comprobaciones de GitHub. */
  readonly checks?: ChecksReader | undefined;
  /** Sin él no se arreglan avisos (ADR-061). */
  readonly fixes?: { readonly runner: FixRunner; readonly fixer: Fixer } | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;

const SECURITY = [{ bearerAuth: [] }, { cookieAuth: [] }];
const SAFE_METHODS = new Set(["GET", "HEAD"]);

export const v1Routes: FastifyPluginAsyncTypebox<V1Options> = async (
  app,
  { db, graphMaxBytes, webOrigin, github, editor, dispatcher, checks, fixes, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;
  const READ = {
    permission: "read",
    rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS },
  } as const;

  app.decorateRequest("identity", undefined);

  const fromToken = async (header: string, workspaceId: string): Promise<Identity | undefined> => {
    const token = bearerToken(header);
    const identity = token === undefined ? undefined : await findActiveToken(db, hashToken(token));
    if (identity === undefined) return undefined;
    // Un workspace ajeno (o un id mal formado) responde como si no existiera.
    if (workspaceId !== identity.workspaceId) throw new DomainError("not_found");
    return { workspaceId, permissions: identity.scopes };
  };

  const fromSession = async (
    request: FastifyRequest,
    origin: string,
    workspaceId: string,
  ): Promise<Identity | undefined> => {
    const secret = readSession(request);
    if (secret === undefined) return undefined;
    if (!SAFE_METHODS.has(request.method)) requireSameOrigin(request, origin);
    const session = await resumeSession(db, secret);
    if (session === undefined) return undefined;
    if (!isUuid(workspaceId)) throw new DomainError("not_found");
    const role = await findRole(db, session.userId, workspaceId);
    if (role === undefined) throw new DomainError("not_found");
    const { userId, recent } = session;
    return { workspaceId, permissions: ROLE_PERMISSIONS[role], userId, recent };
  };

  // Quién hace la petición, o `undefined` si no se sabe (401). Con `Authorization`, la cookie no
  // cuenta.
  const identify = (request: FastifyRequest, workspaceId: string) => {
    const header = request.headers.authorization;
    if (header !== undefined) return fromToken(header, workspaceId);
    return webOrigin === undefined ? undefined : fromSession(request, webOrigin, workspaceId);
  };

  // Autenticación en `preParsing`: después del límite de peticiones (onRequest) y antes de leer el
  // cuerpo, para no aceptar 5 MiB de quien no tiene acceso.
  app.addHook("preParsing", async (request, reply, payload) => {
    const { workspaceId = "" } = request.params as { workspaceId?: string };
    const identity = await identify(request, workspaceId);
    if (identity === undefined) {
      reply.header("www-authenticate", 'Bearer realm="infra-map"');
      throw new HttpError(401);
    }
    const { permission } = request.routeOptions.config;
    if (permission !== undefined && !identity.permissions.includes(permission)) {
      throw new HttpError(403);
    }
    request.identity = identity;
    return payload;
  });

  if (webOrigin !== undefined) await app.register(manageRoutes, { db, webOrigin, rateLimit });
  await app.register(githubRoutes, {
    prefix: "/github",
    db,
    github,
    editor: editor?.client,
    dispatcher,
    rateLimit,
  });
  await app.register(jobRoutes, { db, dispatcher, rateLimit });
  await app.register(checkRoutes, { db, checks, rateLimit });
  await app.register(fixRoutes, { db, fixes, checks, rateLimit });
  await app.register(pieceRoutes, { db, pieces: editor?.pieces, checks, rateLimit });
  await app.register(startRoutes, { db, starter: editor?.starter, dispatcher, rateLimit });
  await app.register(proposalRoutes, { db, proposer: editor?.proposer, checks, rateLimit });
  await app.register(deliveryRoutes, { db, rateLimit });
  await app.register(reviewRoutes, { db, rateLimit });
  await app.register(handoverRoutes, { db, rateLimit });
  await app.register(projectTaskRoutes, { db, pulls: editor?.pulls, rateLimit });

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
    request: { identity: Identity | undefined; headers: Record<string, unknown> },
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
