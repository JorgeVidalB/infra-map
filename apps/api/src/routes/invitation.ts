import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import { clearInvitation, readInvitationCookie, setInvitation } from "../auth/cookies.ts";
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

// Ver y aceptar una invitación (ADR-053, L6), bajo /v1/auth/invitation; el alta está en auth.ts. La web manda el secreto del
// enlace una vez; se queda en una cookie `HttpOnly` y la web no lo guarda. El `Origin` ya lo
// comprueba auth.ts.

export interface InvitationOptions {
  readonly db: Db;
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
  { db, requireSession, read, write },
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
      setInvitation(reply, request.body.secret);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/",
    {
      config: read,
      schema: {
        summary: "La invitación guardada, sin necesidad de sesión (404 si no vale)",
        response: { 200: ReceivedInvitation },
      },
    },
    async (request) => {
      const { email, workspace, role } = await readInvitation(db, secretOf(request));
      return { email, workspace: { name: workspace.name }, role };
    },
  );

  app.post(
    "/accept",
    {
      config: write,
      schema: {
        summary:
          "Una persona con cuenta acepta la invitación (409 `already_exists` si ya es miembro)",
        security: SECURITY,
        response: { 200: AcceptedInvitation },
      },
    },
    async (request, reply) => {
      const { userId } = await requireSession(request, reply);
      const workspaceId = await acceptInvitation(db, userId, secretOf(request));
      clearInvitation(reply);
      return { workspaceId };
    },
  );
};
