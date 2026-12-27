import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { looksLikeSecret } from "@infra-map/override/secrets";

import type { Db } from "../db/database.ts";
import { deleteHandoverAccount, markHandover, readHandover } from "../db/handover.ts";
import { DomainError } from "../domain/errors.ts";
import { personOf } from "./identity.ts";
import {
  Handover,
  HandoverAccountBody,
  HandoverAccountParams,
  HandoverStepBody,
  HandoverStepParams,
  NoContent,
  ProjectParams,
} from "./schemas.ts";

// Traspaso guiado (ADR-065, C9 y C10). Lo marca un dueño; lo leen todos los miembros, y ningún token.
// Aquí no se transfiere nada: solo se apunta lo que la persona hizo en GitHub y en cada cuenta.

export interface HandoverRoutesOptions {
  readonly db: Db;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

/** Es una lista de cuentas, no un sitio donde guardar sus claves. */
function assertNoSecret(...texts: string[]): void {
  if (texts.some(looksLikeSecret)) throw new DomainError("contains_secret");
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const handoverRoutes: FastifyPluginAsyncTypebox<HandoverRoutesOptions> = async (
  app,
  { db, rateLimit },
) => {
  const MANAGE = {
    permission: "manage",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get(
    "/projects/:projectId/handover",
    {
      config: {
        permission: "read",
        rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS },
      },
      schema: {
        summary: "Los pasos del traspaso y las cuentas que hay que pasar al cliente",
        description:
          "Las cuentas son los servicios y las bases de datos del último mapa, y las añadidas a mano.",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: Handover },
      },
    },
    async (request) => readHandover(db, personOf(request).workspaceId, request.params.projectId),
  );

  app.put(
    "/projects/:projectId/handover/steps/:step",
    {
      config: MANAGE,
      schema: {
        summary: "Marca un paso y guarda su nota",
        description: "422 `contains_secret` si la nota lleva una clave.",
        security: SECURITY,
        params: HandoverStepParams,
        body: HandoverStepBody,
        response: { 200: Handover },
      },
    },
    async (request) => {
      const { projectId, step } = request.params;
      assertNoSecret(request.body.note);
      return markHandover(db, personOf(request), projectId, { step }, request.body);
    },
  );

  app.put(
    "/projects/:projectId/handover/accounts",
    {
      config: MANAGE,
      schema: {
        summary: "Marca la cuenta de un servicio, o la añade si no está",
        description:
          "409 `quota_exceeded` si no caben más. 422 `contains_secret` si el nombre o la nota llevan una clave.",
        security: SECURITY,
        params: ProjectParams,
        body: HandoverAccountBody,
        response: { 200: Handover },
      },
    },
    async (request) => {
      const { name, ...mark } = request.body;
      assertNoSecret(name, mark.note);
      const target = { step: "account", account: name } as const;
      return markHandover(db, personOf(request), request.params.projectId, target, mark);
    },
  );

  app.delete(
    "/projects/:projectId/handover/accounts/:accountId",
    {
      config: MANAGE,
      schema: {
        summary: "Quita una cuenta de la lista; una del mapa vuelve a quedar pendiente",
        security: SECURITY,
        params: HandoverAccountParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { projectId, accountId } = request.params;
      await deleteHandoverAccount(db, personOf(request).workspaceId, projectId, accountId);
      return reply.status(204).send(null);
    },
  );
};
