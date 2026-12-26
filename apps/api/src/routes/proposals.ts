import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { MapEdit } from "@infra-map/override";
import type { Static } from "typebox";

import type { Db } from "../db/database.ts";
import {
  disableEditing,
  dropProposal,
  findOpenProposal,
  listEditing,
  openProposal,
  type PendingProposal,
  saveProposal,
  startProposal,
} from "../db/proposals.ts";
import { DomainError } from "../domain/errors.ts";
import type { ChecksReader } from "../github/checks.ts";
import { GithubError } from "../github/http.ts";
import type { Proposer } from "../github/proposals.ts";
import { proposalBranch } from "../github/pulls.ts";
import { HttpError } from "../http-error.ts";
import { identityOf } from "./identity.ts";
import { EditingList, NoContent, ProjectParams, ProposeBody, WorkspaceParams } from "./schemas.ts";

// Proponer cambios del mapa con un PR y seguirlo (ADR-060). El PR se acepta en GitHub.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export interface ProposalRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no se puede proponer nada. */
  readonly proposer: Proposer | undefined;
  readonly checks: ChecksReader | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

/** Una pieza se oculta o cambia de texto, no las dos cosas. */
function toEdit({ hide, ...fields }: Static<typeof ProposeBody>["edits"][number]): MapEdit {
  if (hide === undefined) return fields;
  if (fields.name !== undefined || fields.description !== undefined) {
    throw new DomainError("invalid_edit");
  }
  return { id: fields.id, hide };
}

interface Log {
  readonly warn: (data: object, text: string) => void;
}

/** GitHub no contesta o rechaza lo que se le pide: no es culpa de quien lo pidió. */
export function asUnavailable(error: unknown, log: Log): unknown {
  if (!(error instanceof GithubError)) return error;
  log.warn({ code: error.code, status: error.status }, "github no atendió la propuesta");
  return new HttpError(503);
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const proposalRoutes: FastifyPluginAsyncTypebox<ProposalRoutesOptions> = async (
  app,
  { db, proposer, checks, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.get(
    "/proposals",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "En qué proyectos se pueden proponer cambios y la última propuesta de cada uno",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        params: WorkspaceParams,
        response: { 200: EditingList },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (proposer === undefined) return { enabled: false, projects: [], items: [] };
      return { enabled: true, ...(await listEditing(db, identityOf(request).workspaceId)) };
    },
  );

  if (proposer === undefined) return;

  /** Pregunta a GitHub cómo está el PR y lo guarda. */
  const refresh = async (workspaceId: string, pending: PendingProposal): Promise<void> => {
    const { id, number, githubId, installationId, editorInstallationId } = pending;
    if (editorInstallationId === null) throw new DomainError("editing_disabled");
    const editor = { githubId, installationId: editorInstallationId };
    const [state, result] = await Promise.all([
      proposer.stateOf(editor, number),
      checks?.read({ githubId, installationId }, proposalBranch(id)),
    ]);
    if (state === "disabled") {
      await disableEditing(db, workspaceId, editor);
      throw new DomainError("editing_disabled");
    }
    await saveProposal(db, workspaceId, id, {
      state,
      checks: result?.allowed === true ? result.items : undefined,
    });
  };

  app.post(
    "/projects/:projectId/proposals",
    {
      config: WRITE,
      schema: {
        summary: "Propone cambios del mapa: abre un PR en el repositorio del proyecto",
        description:
          "409 `proposal_open` si ya hay una sin terminar, `map_outdated` si el archivo cambió después " +
          "de hacer ese mapa y `editing_disabled` si falta el permiso en GitHub.",
        security: SECURITY,
        params: ProjectParams,
        body: ProposeBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId, userId } = identityOf(request);
      // Solo personas (F6): queda apuntado quién propone cada cambio.
      if (userId === undefined) throw new HttpError(403);
      const { projectId } = request.params;
      const edits = request.body.edits.map(toEdit);
      const { analysisId, taskId } = request.body;
      const chooser = { workspaceId, userId };
      const started = await startProposal(db, chooser, projectId, { analysisId, edits, taskId });
      const { repo, ...proposal } = started;
      const { id } = proposal;
      let result;
      try {
        result = await proposer.propose(repo, { ...proposal, edits });
      } catch (error) {
        await dropProposal(db, workspaceId, id);
        throw asUnavailable(error, request.log);
      }
      if (!result.ok) {
        await dropProposal(db, workspaceId, id);
        if (result.problem === "editing_disabled") await disableEditing(db, workspaceId, repo);
        throw new DomainError(result.problem);
      }
      await openProposal(db, workspaceId, id, result.number, taskId);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/projects/:projectId/proposals/refresh",
    {
      config: WRITE,
      schema: {
        summary: "Mira ahora en GitHub cómo está la propuesta abierta del proyecto",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      const pending = await findOpenProposal(db, workspaceId, request.params.projectId);
      try {
        if (pending !== undefined) await refresh(workspaceId, pending);
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      return reply.status(204).send(null);
    },
  );
};
