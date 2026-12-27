import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";

import type { Db } from "../db/database.ts";
import { createInvitation, listInvitations, revokeInvitation } from "../db/invitations.ts";
import { listMembers, removeMember, setMemberRole } from "../db/members.ts";
import { deleteProject } from "../db/projects.ts";
import { listTokens, revokeToken } from "../db/tokens.ts";
import { deleteWorkspace, renameWorkspace } from "../db/workspaces.ts";
import { DomainError } from "../domain/errors.ts";
import { invitationUrl } from "../domain/invitations.ts";
import { TOKEN_DEFAULT_DAYS } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { identityOf } from "./identity.ts";
import {
  CreatedInvitation,
  CreatedToken,
  CreateInvitationBody,
  CreateTokenBody,
  InvitationList,
  InvitationParams,
  MemberList,
  MemberParams,
  NoContent,
  ProjectParams,
  SetRoleBody,
  TokenList,
  TokenParams,
  WorkspaceBody,
  WorkspaceParams,
} from "./schemas.ts";

// Lo que solo hace un dueño con su sesión: miembros, invitaciones y tokens (ADR-053, L4–L6) y borrar
// proyectos (ADR-056, J1 y J2), el workspace entero (ADR-058, P8) o cambiarle el nombre (ADR-065). Se registra dentro de v1.ts y hereda su autenticación; ningún token `im_…` tiene este permiso.

export interface ManageOptions {
  readonly db: Db;
  readonly webOrigin: string;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

const config = (max: number) =>
  ({ permission: "manage", rateLimit: { max, timeWindow: MINUTE_MS } }) as const;

export const manageRoutes: FastifyPluginAsyncTypebox<ManageOptions> = async (
  app,
  { db, webOrigin, rateLimit },
) => {
  const READ = config(rateLimit.read);
  const WRITE = config(rateLimit.write);

  // Llevan correos y, al crear, un secreto que se muestra una vez.
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.patch(
    "",
    {
      config: WRITE,
      schema: {
        summary: "Cambia el nombre del workspace",
        security: SECURITY,
        params: WorkspaceParams,
        body: WorkspaceBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await renameWorkspace(db, identityOf(request).workspaceId, request.body.name);
      return reply.status(204).send(null);
    },
  );

  app.delete(
    "",
    {
      config: WRITE,
      schema: {
        summary: "Borra el workspace con todo lo que tiene; no se puede deshacer",
        description: "403 `recent_login_required` si hay que volver a entrar.",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId, recent } = identityOf(request);
      if (recent !== true) throw new DomainError("recent_login_required");
      await deleteWorkspace(db, workspaceId);
      return reply.status(204).send(null);
    },
  );

  app.delete(
    "/projects/:projectId",
    {
      config: WRITE,
      schema: {
        summary: "Borra un proyecto y todos sus análisis; no se puede deshacer",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await deleteProject(db, identityOf(request).workspaceId, request.params.projectId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/members",
    {
      config: READ,
      schema: {
        summary: "Lista los miembros",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: MemberList },
      },
    },
    async (request) => ({ items: await listMembers(db, identityOf(request).workspaceId) }),
  );

  app.patch(
    "/members/:userId",
    {
      config: WRITE,
      schema: {
        summary: "Cambia el rol de un miembro (409 `last_owner` si es el único dueño)",
        security: SECURITY,
        params: MemberParams,
        body: SetRoleBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      await setMemberRole(db, workspaceId, request.params.userId, request.body.role);
      return reply.status(204).send(null);
    },
  );

  app.delete(
    "/members/:userId",
    {
      config: WRITE,
      schema: {
        summary: "Quita a un miembro (409 `last_owner` si es el único dueño)",
        security: SECURITY,
        params: MemberParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await removeMember(db, identityOf(request).workspaceId, request.params.userId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/invitations",
    {
      config: READ,
      schema: {
        summary: "Lista las invitaciones pendientes (sin su enlace)",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: InvitationList },
      },
    },
    async (request) => ({ items: await listInvitations(db, identityOf(request).workspaceId) }),
  );

  app.post(
    "/invitations",
    {
      config: WRITE,
      schema: {
        summary: "Invita a un correo; el enlace solo aparece en esta respuesta",
        security: SECURITY,
        params: WorkspaceParams,
        body: CreateInvitationBody,
        response: { 201: CreatedInvitation },
      },
    },
    async (request, reply) => {
      const { workspaceId, userId } = identityOf(request);
      const created = await createInvitation(db, {
        workspaceId,
        email: request.body.email,
        role: request.body.role,
        invitedBy: userId,
      });
      return reply.status(201).send({
        invitation: created.invitation,
        url: invitationUrl(webOrigin, created.secret),
      });
    },
  );

  app.delete(
    "/invitations/:invitationId",
    {
      config: WRITE,
      schema: {
        summary: "Anula una invitación pendiente",
        security: SECURITY,
        params: InvitationParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      await revokeInvitation(db, identityOf(request).workspaceId, request.params.invitationId);
      return reply.status(204).send(null);
    },
  );

  app.get(
    "/tokens",
    {
      config: READ,
      schema: {
        summary: "Lista los tokens activos de la CLI y la CI (sin su valor)",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: TokenList },
      },
    },
    async (request) => ({ items: await listTokens(db, identityOf(request).workspaceId) }),
  );

  app.post(
    "/tokens",
    {
      config: WRITE,
      schema: {
        summary: "Crea un token; su valor solo aparece en esta respuesta",
        security: SECURITY,
        params: WorkspaceParams,
        body: CreateTokenBody,
        response: { 201: CreatedToken },
      },
    },
    async (request, reply) => {
      const { name, scopes, days } = request.body;
      const created = await createToken(db, {
        workspaceId: identityOf(request).workspaceId,
        name,
        scopes,
        days: days ?? TOKEN_DEFAULT_DAYS,
      });
      return reply.status(201).send({
        id: created.tokenId,
        token: created.token,
        expiresAt: created.expiresAt.toISOString(),
      });
    },
  );

  app.delete(
    "/tokens/:tokenId",
    {
      config: WRITE,
      schema: {
        summary: "Revoca un token",
        security: SECURITY,
        params: TokenParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = identityOf(request);
      if (!(await revokeToken(db, workspaceId, request.params.tokenId))) {
        throw new DomainError("not_found");
      }
      return reply.status(204).send(null);
    },
  );
};
