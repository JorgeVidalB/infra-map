import { createHash, timingSafeEqual } from "node:crypto";

import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import {
  clearGithubFlow,
  type GithubFlow,
  readGithubFlow,
  readSession,
  setGithubFlow,
} from "../auth/cookies.ts";
import { randomSecret } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import {
  type Chooser,
  connectRepository,
  disconnectRepository,
  listConnections,
  listOffers,
} from "../db/github.ts";
import { resumeSession } from "../db/sessions.ts";
import { findRole } from "../db/users.ts";
import type { GithubClient, GithubRepository } from "../github/client.ts";
import { GithubError } from "../github/http.ts";
import { HttpError } from "../http-error.ts";
import type { Dispatcher } from "../jobs/dispatcher.ts";
import { type Identity, identityOf, type Permission, ROLE_PERMISSIONS } from "./identity.ts";
import {
  ConnectBody,
  ConnectedRepository,
  ConnectionList,
  ConnectionParams,
  isUuid,
  NoContent,
  OfferList,
  StartedGithub,
  StartGithubBody,
  WorkspaceParams,
} from "./schemas.ts";

// Conectar repositorios de GitHub (ADR-055). Un dueño confirma en GitHub quién es, y solo puede
// conectar lo que GitHub dice que ve. El `installation_id` que GitHub añade a la vuelta se puede
// falsificar: no se lee.

interface RateLimit {
  readonly write: number;
  readonly read: number;
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

function noStore(_request: FastifyRequest, reply: FastifyReply, done: () => void): void {
  reply.header("cache-control", "no-store");
  done();
}

function authorize(
  reply: FastifyReply,
  github: GithubClient,
  workspaceId: string,
  installed: boolean,
): string {
  const flow: GithubFlow = {
    state: randomSecret(),
    verifier: randomSecret(),
    workspaceId,
    installed,
  };
  setGithubFlow(reply, flow);
  const codeChallenge = createHash("sha256").update(flow.verifier).digest("base64url");
  return github.authorizeUrl({ state: flow.state, codeChallenge });
}

const configFor = (permission: Permission, max: number) => ({
  permission,
  rateLimit: { max, timeWindow: MINUTE_MS },
});

function chooserOf(identity: Identity): Chooser {
  const { workspaceId, userId } = identity;
  // `manage` es solo de personas; esto se lo dice también a los tipos.
  if (userId === undefined) throw new HttpError(403);
  return { workspaceId, userId };
}

export interface GithubRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no hay más rutas. */
  readonly github: GithubClient | undefined;
  /** App que propone cambios (ADR-060). Sin ella no se puede activar. */
  readonly editor: GithubClient | undefined;
  /** Con él, conectar un repositorio pide también su primer análisis. */
  readonly dispatcher: Dispatcher | undefined;
  readonly rateLimit: RateLimit;
}

/** Bajo /v1/workspaces/:workspaceId/github. Se registra en v1.ts y hereda su autenticación. */
export const githubRoutes: FastifyPluginAsyncTypebox<GithubRoutesOptions> = async (
  app,
  { db, github, editor, dispatcher, rateLimit },
) => {
  const MANAGE = configFor("manage", rateLimit.write);

  app.addHook("onRequest", noStore);

  app.get(
    "/repositories",
    {
      config: configFor("read", rateLimit.read),
      schema: {
        summary: "Lista los repositorios de GitHub conectados",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        params: WorkspaceParams,
        response: { 200: ConnectionList },
      },
    },
    async (request) => ({
      enabled: github !== undefined,
      items: await listConnections(db, identityOf(request).workspaceId),
    }),
  );

  if (github === undefined) return;

  app.post(
    "/connect",
    {
      config: MANAGE,
      schema: {
        summary: "Empieza la conexión: devuelve la dirección de GitHub a la que ir",
        description:
          "Con `install: true` va a la página donde se elige a qué repositorios da acceso la app.",
        security: SECURITY,
        params: WorkspaceParams,
        body: StartGithubBody,
        response: { 200: StartedGithub },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      const { install } = request.body;
      const url = authorize(reply, github, workspaceId, install);
      return { url: install ? github.installUrl : url };
    },
  );

  if (editor !== undefined) {
    app.post(
      "/edits",
      {
        config: MANAGE,
        schema: {
          summary:
            "Empieza a activar los cambios por PR: devuelve la dirección de GitHub a la que ir",
          description:
            "Es otra app, con permiso de escritura. `install` funciona como en `connect`.",
          security: SECURITY,
          params: WorkspaceParams,
          body: StartGithubBody,
          response: { 200: StartedGithub },
        },
      },
      async (request, reply) => {
        const { install } = request.body;
        const url = authorize(reply, editor, identityOf(request).workspaceId, install);
        return { url: install ? editor.installUrl : url };
      },
    );
  }

  app.get(
    "/available",
    {
      config: configFor("manage", rateLimit.read),
      schema: {
        summary: "Lista los repositorios que esta persona puede conectar (dura una hora)",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: OfferList },
      },
    },
    async (request) => ({ items: await listOffers(db, chooserOf(identityOf(request))) }),
  );

  app.post(
    "/repositories",
    {
      config: MANAGE,
      schema: {
        summary: "Conecta un repositorio con un proyecto (nuevo si no se indica)",
        description:
          "404 si no está en la lista de la persona; 409 `already_exists` si ya está conectado o el " +
          "proyecto ya tiene uno.",
        security: SECURITY,
        params: WorkspaceParams,
        body: ConnectBody,
        response: { 201: ConnectedRepository },
      },
    },
    async (request, reply) => {
      const { githubId, projectId } = request.body;
      const chooser = chooserOf(identityOf(request));
      const analyze = dispatcher !== undefined;
      const connected = await connectRepository(db, chooser, { githubId, projectId, analyze });
      await dispatcher?.wake();
      return reply.status(201).send(connected);
    },
  );

  app.delete(
    "/repositories/:connectionId",
    {
      config: MANAGE,
      schema: {
        summary: "Desconecta un repositorio; el proyecto y sus análisis se conservan",
        security: SECURITY,
        params: ConnectionParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await disconnectRepository(db, identityOf(request).workspaceId, request.params.connectionId);
      return reply.status(204).send(null);
    },
  );
};

export interface GithubReturnOptions {
  readonly db: Db;
  readonly github: GithubClient;
  /** Guarda lo que GitHub dice que la persona puede ver. */
  readonly save: (chooser: Chooser, repositories: readonly GithubRepository[]) => Promise<void>;
  /** Parámetro de la web que cuenta cómo acabó. */
  readonly param: "github" | "cambios";
  readonly webOrigin: string;
  readonly rateLimit: RateLimit;
}

/** Cómo acabó la vuelta de GitHub. La web elige el texto. */
type Outcome = "listo" | "cancelado" | "caducado" | "error";

function sameState(received: unknown, expected: string): boolean {
  if (typeof received !== "string") return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const CODE_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * Bajo /v1/github, y bajo /v1/github/edits para la app que propone cambios (ADR-060): a dónde vuelve el navegador desde GitHub. Son visitas, no peticiones de la web:
 * siempre responden con una redirección a una dirección fija de la web.
 */
export const githubReturnRoutes: FastifyPluginAsyncTypebox<GithubReturnOptions> = async (
  app,
  { db, github, save, param, webOrigin, rateLimit },
) => {
  const config = { rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } };
  app.addHook("onRequest", noStore);

  const toWeb = (reply: FastifyReply, workspaceId: string, outcome: Outcome) =>
    reply.redirect(`${webOrigin}/w/${workspaceId}/repositorios?${param}=${outcome}`, 303);

  // La conexión en curso, si quien vuelve sigue siendo dueño de ese workspace.
  const currentFlow = async (
    request: FastifyRequest,
  ): Promise<{ flow: GithubFlow; chooser: Chooser } | undefined> => {
    const flow = readGithubFlow(request);
    const secret = readSession(request);
    if (flow === undefined || secret === undefined || !isUuid(flow.workspaceId)) return undefined;
    const session = await resumeSession(db, secret);
    if (session === undefined) return undefined;
    const role = await findRole(db, session.userId, flow.workspaceId);
    if (role === undefined || !ROLE_PERMISSIONS[role].includes("manage")) return undefined;
    return { flow, chooser: { workspaceId: flow.workspaceId, userId: session.userId } };
  };

  app.get(
    "/callback",
    { config, schema: { summary: "Vuelta de GitHub tras confirmar quién es la persona" } },
    async (request, reply) => {
      const current = await currentFlow(request);
      clearGithubFlow(reply);
      if (current === undefined) return reply.redirect(`${webOrigin}/w`, 303);
      const { flow, chooser } = current;
      const { workspaceId } = chooser;
      const query = request.query as Record<string, unknown>;
      if (!sameState(query["state"], flow.state)) return toWeb(reply, workspaceId, "caducado");
      const { code } = query;
      if (query["error"] !== undefined) return toWeb(reply, workspaceId, "cancelado");
      if (typeof code !== "string" || !CODE_PATTERN.test(code)) {
        return toWeb(reply, workspaceId, "error");
      }

      let access;
      try {
        access = await github.listRepositories({ code, codeVerifier: flow.verifier });
      } catch (error) {
        if (!(error instanceof GithubError)) throw error;
        request.log.warn({ code: error.code }, "github no dio la lista de repositorios");
        return toWeb(reply, workspaceId, "error");
      }
      if (!access.revoked) request.log.warn("github no confirmó que anuló el permiso");
      await save(chooser, access.repositories);
      // La primera vez falta instalar la app. Si ya viene de ahí, la instalación espera a que la
      // apruebe el dueño de la organización: la web lo explica.
      if (!access.installed && !flow.installed) {
        authorize(reply, github, workspaceId, true);
        return reply.redirect(github.installUrl, 303);
      }
      return toWeb(reply, workspaceId, "listo");
    },
  );

  app.get(
    "/setup",
    { config, schema: { summary: "Vuelta de GitHub tras instalar la app o cambiar su acceso" } },
    async (request, reply) => {
      // Sin una conexión empezada en este navegador, no se hace nada.
      const current = await currentFlow(request);
      if (current === undefined) return reply.redirect(`${webOrigin}/w`, 303);
      return reply.redirect(authorize(reply, github, current.chooser.workspaceId, true), 303);
    },
  );
};
