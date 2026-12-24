import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import { clearInvitation, readInvitationCookie, setInvitation } from "../auth/cookies.ts";
import { requireSameOrigin } from "../auth/same-origin.ts";
import type { Db } from "../db/database.ts";
import { acceptInvitation, readInvitation } from "../db/invitations.ts";
import type { Session } from "../db/sessions.ts";
import { DomainError } from "../domain/errors.ts";
import {
  AcceptedInvitation,
  InvitationSecretBody,
  NoContent,
  ReceivedInvitation,
} from "./schemas.ts";

// Aceptar una invitación (ADR-053, L6), bajo /v1/auth/invitation. La web manda el secreto del
// enlace una vez; se queda en una cookie `HttpOnly` mientras la persona entra, y la web no lo guarda.

export interface InvitationOptions {
  readonly db: Db;
  readonly webOrigin: string;
  readonly requireSession: (request: FastifyRequest, reply: FastifyReply) => Promise<Session>;
  readonly read: object;
  readonly write: object;
}

const SECURITY = [{ cookieAuth: [] }];

function secretOf(request: FastifyRequest): string {
  const secret = readInvitationCookie(request);
  if (secret === undefined) throw new DomainError("not_found");
  return secret;
}

export const invitationRoutes: FastifyPluginAsyncTypebox<InvitationOptions> = async (
  app,
  { db, webOrigin, requireSession, read, write },
) => {
  app.put(
    "/",
    {
      config: write,
      schema: {
        summary: "Guarda el secreto del enlace mientras la persona entra",
        body: InvitationSecretBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      requireSameOrigin(request, webOrigin);
      // No dice si es válida: eso solo lo sabe, después de entrar, la persona invitada.
      setInvitation(reply, request.body.secret);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/",
    {
      config: read,
      schema: {
        summary: "La invitación guardada (403 `other_email` si es para otro correo)",
        security: SECURITY,
        response: { 200: ReceivedInvitation },
      },
    },
    async (request, reply) => {
      const { userId } = await requireSession(request, reply);
      const { workspace, role } = await readInvitation(db, userId, secretOf(request));
      return { workspace: { name: workspace.name }, role };
    },
  );

  app.post(
    "/accept",
    {
      config: write,
      schema: {
        summary: "Acepta la invitación (409 `already_exists` si ya es miembro)",
        security: SECURITY,
        response: { 200: AcceptedInvitation },
      },
    },
    async (request, reply) => {
      requireSameOrigin(request, webOrigin);
      const { userId } = await requireSession(request, reply);
      const workspaceId = await acceptInvitation(db, userId, secretOf(request));
      clearInvitation(reply);
      return { workspaceId };
    },
  );
};
