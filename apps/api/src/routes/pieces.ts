import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { isPieceFolder, isPieceName, renderTemplate } from "@infra-map/templates";

import type { Db } from "../db/database.ts";
import {
  dropPiece,
  findEditable,
  findOpenPiece,
  listPieces,
  openPiece,
  savePiece,
  startPiece,
} from "../db/pieces.ts";
import { disableEditing } from "../db/proposals.ts";
import { DomainError } from "../domain/errors.ts";
import type { ChecksReader } from "../github/checks.ts";
import {
  type PieceCreator,
  piecePath,
  type PieceRequest,
  type PieceResult,
} from "../github/pieces.ts";
import { proposalBranch } from "../github/pulls.ts";
import { HttpError } from "../http-error.ts";
import { identityOf } from "./identity.ts";
import { asUnavailable } from "./proposals.ts";
import {
  NoContent,
  AddPieceBody,
  PieceBody,
  PieceList,
  PiecePreview,
  ProjectParams,
  WorkspaceParams,
} from "./schemas.ts";

// Añadir piezas nuevas con un PR y seguirlo (ADR-062). El PR se acepta en GitHub.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];
const PROBLEMS =
  "409 `folder_taken` si esa carpeta ya existe, `js_workspace` si el proyecto agrupa sus piezas de " +
  "JavaScript y `editing_disabled` si falta el permiso en GitHub. 422 `invalid_piece` si el nombre o la " +
  "carpeta no sirven.";

export interface PieceRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no se puede añadir nada. */
  readonly pieces: PieceCreator | undefined;
  readonly checks: ChecksReader | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

function assertValid({ name, folder }: PieceRequest): void {
  if (!isPieceName(name) || !isPieceFolder(folder)) throw new DomainError("invalid_piece");
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const pieceRoutes: FastifyPluginAsyncTypebox<PieceRoutesOptions> = async (
  app,
  { db, pieces, checks, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.get(
    "/pieces",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "La última pieza nueva propuesta en cada proyecto",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        params: WorkspaceParams,
        response: { 200: PieceList },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (pieces === undefined) return { enabled: false, items: [] };
      return { enabled: true, items: await listPieces(db, identityOf(request).workspaceId) };
    },
  );

  if (pieces === undefined) return;

  /** Lo que contestó GitHub, o el error que corresponda. */
  const accept = async <T>(
    workspaceId: string,
    repo: Parameters<typeof disableEditing>[2],
    result: PieceResult<T>,
  ): Promise<T> => {
    if (result.ok) return result.value;
    if (result.problem === "editing_disabled") await disableEditing(db, workspaceId, repo);
    throw new DomainError(result.problem);
  };

  app.post(
    "/projects/:projectId/pieces/preview",
    {
      config: WRITE,
      schema: {
        summary: "Comprueba si se puede añadir una pieza y qué archivos tendría, sin crear nada",
        description: PROBLEMS,
        security: SECURITY,
        params: ProjectParams,
        body: PieceBody,
        response: { 200: PiecePreview },
      },
    },
    async (request) => {
      const { workspaceId, userId } = identityOf(request);
      if (userId === undefined) throw new HttpError(403);
      const piece = request.body;
      assertValid(piece);
      const repo = await findEditable(db, workspaceId, request.params.projectId);
      try {
        await accept(workspaceId, repo, await pieces.check(repo, piece));
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      return {
        path: piecePath(piece),
        files: renderTemplate(piece.template, piece.name).map((file) => file.path),
      };
    },
  );

  app.post(
    "/projects/:projectId/pieces",
    {
      config: WRITE,
      schema: {
        summary: "Añade una pieza nueva: abre un PR con sus archivos",
        description: `409 \`proposal_open\` si ya hay una sin terminar. ${PROBLEMS}`,
        security: SECURITY,
        params: ProjectParams,
        body: AddPieceBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId, userId } = identityOf(request);
      // Solo personas (P6): queda apuntado quién propone cada pieza.
      if (userId === undefined) throw new HttpError(403);
      const { taskId, ...piece } = request.body;
      assertValid(piece);
      const { projectId } = request.params;
      const { id, repo } = await startPiece(db, { workspaceId, userId }, projectId, piece, taskId);
      let number: number;
      try {
        number = await accept(workspaceId, repo, await pieces.propose(repo, { ...piece, id }));
      } catch (error) {
        await dropPiece(db, workspaceId, id);
        throw asUnavailable(error, request.log);
      }
      await openPiece(db, workspaceId, id, number, taskId);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/projects/:projectId/pieces/refresh",
    {
      config: WRITE,
      schema: {
        summary: "Mira ahora en GitHub cómo está la pieza propuesta en el proyecto",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      const open = await findOpenPiece(db, workspaceId, request.params.projectId);
      if (open === undefined) return reply.status(204).send(null);
      const { id, number, githubId, installationId, editorInstallationId } = open;
      if (editorInstallationId === null) throw new DomainError("editing_disabled");
      const editor = { githubId, installationId: editorInstallationId };
      try {
        const [state, result] = await Promise.all([
          pieces.stateOf(editor, number),
          checks?.read({ githubId, installationId }, proposalBranch(id)),
        ]);
        if (state === "disabled") {
          await disableEditing(db, workspaceId, editor);
          throw new DomainError("editing_disabled");
        }
        await savePiece(db, workspaceId, id, {
          state,
          checks: result?.allowed === true ? result.items : undefined,
        });
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      return reply.status(204).send(null);
    },
  );
};
