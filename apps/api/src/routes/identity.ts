import type { Role, TokenScope } from "../db/schema.ts";
import { HttpError } from "../http-error.ts";

// Quién hace la petición y qué puede hacer en un workspace (ADR-053, L4). Lo rellena el hook de
// autenticación de v1.ts; cada ruta declara en su `config` el permiso que exige.

/** `manage` (miembros, invitaciones, tokens, conexión con GitHub y borrar proyectos o el workspace) es solo de personas: ningún token lo tiene. */
export type Permission = TokenScope | "manage";

export interface Identity {
  readonly workspaceId: string;
  readonly permissions: readonly Permission[];
  /** La persona, si entró con su sesión; con un token no hay. */
  readonly userId?: string | undefined;
  /** Entró hace poco: puede borrar el workspace (ADR-058, P8). */
  readonly recent?: boolean | undefined;
}

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: ["read", "write", "manage"],
  editor: ["read", "write"],
  viewer: ["read"],
};

declare module "fastify" {
  interface FastifyRequest {
    identity: Identity | undefined;
  }
  interface FastifyContextConfig {
    permission?: Permission;
  }
}

export function identityOf(request: { identity: Identity | undefined }): Identity {
  if (request.identity === undefined) throw new HttpError(401);
  return request.identity;
}

/** Solo personas: un token de la CLI no lee ni escribe lo que se habla con un cliente (ADR-064 y ADR-065). */
export function personOf(request: { identity: Identity | undefined }) {
  const { workspaceId, userId } = identityOf(request);
  if (userId === undefined) throw new HttpError(403);
  return { workspaceId, userId };
}
