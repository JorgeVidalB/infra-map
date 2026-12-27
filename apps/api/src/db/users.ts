import { and, asc, eq, sql } from "drizzle-orm";

import type { Db } from "./database.ts";
import { DomainError } from "../domain/errors.ts";
import { removeFrom } from "./members.ts";
import { appUser, invitation, membership, type Role, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Personas y su acceso (ADR-053). Una cuenta nace al aceptar una invitación (signup.ts).

export interface Account {
  readonly user: {
    readonly id: string;
    readonly email: string;
    readonly name: string | null;
    readonly canCreateWorkspaces: boolean;
  };
  readonly workspaces: { readonly id: string; readonly name: string; readonly role: Role }[];
}

export async function readAccount(db: Db, userId: string): Promise<Account | undefined> {
  return withScope(db, { userId }, async (tx) => {
    const [user] = await tx
      .select({
        id: appUser.id,
        email: appUser.email,
        name: appUser.name,
        canCreateWorkspaces: appUser.canCreateWorkspaces,
      })
      .from(appUser)
      .where(eq(appUser.id, userId));
    if (user === undefined) return undefined;
    const workspaces = await tx
      .select({ id: workspace.id, name: workspace.name, role: membership.role })
      .from(membership)
      .innerJoin(workspace, eq(workspace.id, membership.workspaceId))
      .where(eq(membership.userId, userId))
      .orderBy(asc(workspace.name), asc(workspace.id));
    return { user, workspaces };
  });
}

export async function findRole(
  db: Db,
  userId: string,
  workspaceId: string,
): Promise<Role | undefined> {
  const [row] = await withScope(db, { userId }, (tx) =>
    tx
      .select({ role: membership.role })
      .from(membership)
      .where(and(eq(membership.userId, userId), eq(membership.workspaceId, workspaceId))),
  );
  return row?.role;
}

/** Deja, o no, que una persona cree workspaces (ADR-065, C2). Solo desde el comando `admin`. */
export async function allowWorkspaces(db: Db, userId: string, allowed: boolean): Promise<void> {
  const changed = await withScope(db, { userId }, (tx) =>
    tx
      .update(appUser)
      .set({ canCreateWorkspaces: allowed })
      .where(eq(appUser.id, userId))
      .returning({ id: appUser.id }),
  );
  if (changed.length === 0) throw new DomainError("not_found");
}

/**
 * Borra a la persona, sus llaves, códigos y sesiones, y la saca de todos sus workspaces (ADR-058, P7).
 * `last_owner` si dejaría alguno sin dueño: entonces no cambia nada.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await withScope(db, { userId }, async (tx) => {
    // Bloqueada, no puede entrar en otro workspace mientras tanto.
    const [user] = await tx
      .select({ email: appUser.email })
      .from(appUser)
      .where(eq(appUser.id, userId))
      .for("update");
    if (user === undefined) throw new DomainError("not_found");
    // Siempre en el mismo orden, para que dos bajas a la vez no se esperen una a otra.
    const memberships = await tx
      .select({ workspaceId: membership.workspaceId })
      .from(membership)
      .where(eq(membership.userId, userId))
      .orderBy(asc(membership.workspaceId));
    for (const { workspaceId } of memberships) {
      // Cada workspace se cambia desde su propio ámbito, como exige RLS.
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
      // oxlint-disable-next-line no-await-in-loop -- ídem
      await removeFrom(tx, workspaceId, userId);
      // Su correo tampoco se queda en las invitaciones que recibió.
      // oxlint-disable-next-line no-await-in-loop -- ídem
      await tx
        .delete(invitation)
        .where(and(eq(invitation.workspaceId, workspaceId), eq(invitation.email, user.email)));
    }
    await tx.delete(appUser).where(eq(appUser.id, userId));
  });
}
