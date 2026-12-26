import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { type ProjectPieces, renderProject } from "@infra-map/templates/project";

import type { Db } from "../db/database.ts";
import { requestAnalysis } from "../db/jobs.ts";
import { findEditable } from "../db/pieces.ts";
import { disableEditing } from "../db/proposals.ts";
import { DomainError } from "../domain/errors.ts";
import type { ProjectStarter } from "../github/starter.ts";
import { HttpError } from "../http-error.ts";
import type { Dispatcher } from "../jobs/dispatcher.ts";
import { identityOf } from "./identity.ts";
import { asUnavailable } from "./proposals.ts";
import { NoContent, ProjectParams, StartBody, StartPreview, WorkspaceParams } from "./schemas.ts";

// Crear un proyecto desde cero (ADR-063): la persona crea el repositorio vacío y aquí se llena.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export interface StartRoutesOptions {
  readonly db: Db;
  /** Sin él, estas rutas no existen. */
  readonly starter: ProjectStarter | undefined;
  readonly dispatcher: Dispatcher | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

function assertValid({ web, api }: ProjectPieces): void {
  if (!web && api === null) throw new DomainError("invalid_piece");
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const startRoutes: FastifyPluginAsyncTypebox<StartRoutesOptions> = async (
  app,
  { db, starter, dispatcher, rateLimit },
) => {
  if (starter === undefined) return;

  // Solo un dueño (N5), como al conectar repositorios.
  const MANAGE = {
    permission: "manage",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.post(
    "/start/preview",
    {
      config: MANAGE,
      schema: {
        summary: "Los archivos con los que nacería un proyecto, sin crear nada",
        description: "422 `invalid_piece` si no se elige ninguna pieza.",
        security: SECURITY,
        params: WorkspaceParams,
        body: StartBody,
        response: { 200: StartPreview },
      },
    },
    async (request) => {
      assertValid(request.body);
      return { files: renderProject("proyecto", request.body).map(({ path }) => path) };
    },
  );

  app.post(
    "/projects/:projectId/start",
    {
      config: MANAGE,
      schema: {
        summary:
          "Escribe los primeros archivos en el repositorio vacío del proyecto y pide su mapa",
        description:
          "409 `repository_not_empty` si ya tiene algo y `editing_disabled` si falta el permiso en GitHub. " +
          "422 `invalid_piece` si no se elige ninguna pieza. Tras un 503 se puede repetir.",
        security: SECURITY,
        params: ProjectParams,
        body: StartBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId, userId } = identityOf(request);
      if (userId === undefined) throw new HttpError(403);
      const pieces = request.body;
      assertValid(pieces);
      const { projectId } = request.params;
      const repo = await findEditable(db, workspaceId, projectId);
      let result;
      try {
        result = await starter.start(repo, pieces);
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      if (!result.ok) {
        if (result.problem === "editing_disabled") await disableEditing(db, workspaceId, repo);
        throw new DomainError(result.problem);
      }
      request.log.info({ projectId, userId }, "proyecto creado desde cero");
      if (dispatcher !== undefined) {
        await requestAnalysis(db, workspaceId, projectId);
        await dispatcher.wake();
      }
      return reply.status(204).send(null);
    },
  );
};
