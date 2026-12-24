import { and, asc, eq } from "drizzle-orm";

import type { Db } from "./database.ts";
import { appUser, membership, type Role, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Personas y su acceso (ADR-053). Una cuenta nace al aceptar una invitación (signup.ts).

export interface Account {
  readonly user: { readonly id: string; readonly email: string; readonly name: string | null };
  readonly workspaces: { readonly id: string; readonly name: string; readonly role: Role }[];
}

export async function readAccount(db: Db, userId: string): Promise<Account | undefined> {
  return withScope(db, { userId }, async (tx) => {
    const [user] = await tx
      .select({ id: appUser.id, email: appUser.email, name: appUser.name })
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
