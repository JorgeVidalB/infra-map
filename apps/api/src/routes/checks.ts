import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";

import { findReadable, listChecks } from "../db/checks.ts";
import type { Db } from "../db/database.ts";
import type { ChecksReader } from "../github/checks.ts";
import { GithubError } from "../github/http.ts";
import { HttpError } from "../http-error.ts";
import { updateChecks } from "../jobs/checks.ts";
import { identityOf } from "./identity.ts";
import { CheckList, NoContent, ProjectParams, WorkspaceParams } from "./schemas.ts";

// Comprobaciones de GitHub Actions (ADR-059). El repaso las pone al día; aquí se leen y se piden ya.

const MINUTE_MS = 60_000;
const SECURITY = [{ bearerAuth: [] }, { cookieAuth: [] }];

export interface CheckRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no se pueden pedir. */
  readonly checks: ChecksReader | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const checkRoutes: FastifyPluginAsyncTypebox<CheckRoutesOptions> = async (
  app,
  { db, checks, rateLimit },
) => {
  app.get(
    "/checks",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Último resultado de las comprobaciones de GitHub de cada proyecto",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: CheckList },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (checks === undefined) return { enabled: false, items: [] };
      return { enabled: true, items: await listChecks(db, identityOf(request).workspaceId) };
    },
  );

  if (checks === undefined) return;
  app.post(
    "/projects/:projectId/checks",
    {
      config: { permission: "write", rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Lee ahora en GitHub las comprobaciones del proyecto",
        description: "404 si no tiene repositorio o no podemos leerlo; 503 si GitHub no contesta.",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      const repo = await findReadable(db, workspaceId, request.params.projectId);
      try {
        await updateChecks(db, checks, repo);
      } catch (error) {
        if (!(error instanceof GithubError)) throw error;
        request.log.warn({ code: error.code }, "github no dio las comprobaciones");
        throw new HttpError(503);
      }
      return reply.status(204).send(null);
    },
  );
};
