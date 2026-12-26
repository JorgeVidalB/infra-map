import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";

import type { Db } from "../db/database.ts";
import { findOpenFixes, listFixes, type OpenFix, saveFix } from "../db/fixes.ts";
import { disableEditing } from "../db/proposals.ts";
import { DomainError } from "../domain/errors.ts";
import type { ChecksReader } from "../github/checks.ts";
import type { Fixer } from "../github/fixes.ts";
import { proposalBranch } from "../github/pulls.ts";
import { HttpError } from "../http-error.ts";
import type { FixRunner } from "../jobs/fixes.ts";
import { identityOf } from "./identity.ts";
import { asUnavailable } from "./proposals.ts";
import { FixBody, FixList, NoContent, ProjectParams, WorkspaceParams } from "./schemas.ts";

// Arreglar un aviso del informe con un PR y seguirlo (ADR-061). El PR se acepta en GitHub.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export interface FixRoutesOptions {
  readonly db: Db;
  /** Sin él, la lista responde `enabled: false` y no se puede arreglar nada. */
  readonly fixes: { readonly runner: FixRunner; readonly fixer: Fixer } | undefined;
  readonly checks: ChecksReader | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const fixRoutes: FastifyPluginAsyncTypebox<FixRoutesOptions> = async (
  app,
  { db, fixes, checks, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.get(
    "/fixes",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "El último arreglo de cada aviso de cada proyecto",
        description: "En qué proyectos se pueden pedir lo dice `/proposals`.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        params: WorkspaceParams,
        response: { 200: FixList },
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (fixes === undefined) return { enabled: false, items: [] };
      return { enabled: true, items: await listFixes(db, identityOf(request).workspaceId) };
    },
  );

  if (fixes === undefined) return;
  const { runner, fixer } = fixes;

  /** Pregunta a GitHub cómo está el PR y lo guarda. */
  const refresh = async (workspaceId: string, open: OpenFix): Promise<void> => {
    const { id, number, githubId, installationId, editorInstallationId } = open;
    if (editorInstallationId === null) throw new DomainError("editing_disabled");
    const editor = { githubId, installationId: editorInstallationId };
    const [state, result] = await Promise.all([
      fixer.stateOf(editor, number),
      checks?.read({ githubId, installationId }, proposalBranch(id)),
    ]);
    if (state === "disabled") {
      await disableEditing(db, workspaceId, editor);
      throw new DomainError("editing_disabled");
    }
    await saveFix(db, workspaceId, id, {
      state,
      checks: result?.allowed === true ? result.items : undefined,
    });
  };

  app.post(
    "/projects/:projectId/fixes",
    {
      config: WRITE,
      schema: {
        summary: "Arregla un aviso del mapa: prepara el cambio y abre un PR",
        description:
          "Responde al empezar; cómo acaba se ve en la lista. 409 `proposal_open` si ese aviso ya tiene " +
          "un arreglo sin terminar, `map_outdated` si el código cambió después de hacer ese mapa, " +
          "`fix_busy` si ya se están preparando varios y `editing_disabled` si falta el permiso en " +
          "GitHub. 422 `nothing_to_fix` si no hay nada que se pueda arreglar solo.",
        security: SECURITY,
        params: ProjectParams,
        body: FixBody,
        response: { 202: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId, userId } = identityOf(request);
      // Solo personas (A8): queda apuntado quién pide cada arreglo.
      if (userId === undefined) throw new HttpError(403);
      try {
        await runner.start({ workspaceId, userId }, request.params.projectId, request.body);
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      return reply.status(202).send(null);
    },
  );

  app.post(
    "/projects/:projectId/fixes/refresh",
    {
      config: WRITE,
      schema: {
        summary: "Mira ahora en GitHub cómo están los arreglos abiertos del proyecto",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      const open = await findOpenFixes(db, workspaceId, request.params.projectId);
      try {
        await Promise.all(open.map((fix) => refresh(workspaceId, fix)));
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      return reply.status(204).send(null);
    },
  );
};
