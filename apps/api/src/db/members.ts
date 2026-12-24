import { and, asc, count, eq } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import type { Db } from "./database.ts";
import { appUser, membership, type Role, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Miembros de un workspace (ADR-053, L5). Siempre queda al menos un dueño.

export interface MemberView {
  readonly userId: string;
  readonly email: string;
  readonly name: string | null;
  readonly role: Role;
  readonly since: string;
}

export async function listMembers(db: Db, workspaceId: string): Promise<MemberView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        userId: membership.userId,
        email: appUser.email,
        name: appUser.name,
        role: membership.role,
        since: membership.createdAt,
      })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(eq(membership.workspaceId, workspaceId))
      .orderBy(asc(appUser.email), asc(appUser.id)),
  );
  return rows.map(({ since, ...rest }) => Object.assign(rest, { since: since.toISOString() }));
}

// Cambia o quita a un miembro. Bloquea el workspace: dos dueños que se quitan a la vez no pueden
// dejarlo sin ninguno.
async function changeMember(
  db: Db,
  workspaceId: string,
  userId: string,
  change: (tx: Db) => Promise<unknown>,
  keepsOwner: boolean,
): Promise<void> {
  await withScope(db, { workspaceId }, async (tx) => {
    await tx
      .select({ id: workspace.id })
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .for("update");
    const [member] = await tx
      .select({ role: membership.role })
      .from(membership)
      .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)));
    if (member === undefined) throw new DomainError("not_found");
    if (member.role === "owner" && !keepsOwner) {
      const [owners] = await tx
        .select({ value: count() })
        .from(membership)
        .where(and(eq(membership.workspaceId, workspaceId), eq(membership.role, "owner")));
      if ((owners?.value ?? 0) <= 1) throw new DomainError("last_owner");
    }
    await change(tx);
  });
}

export function setMemberRole(
  db: Db,
  workspaceId: string,
  userId: string,
  role: Role,
): Promise<void> {
  const change = (tx: Db) =>
    tx
      .update(membership)
      .set({ role })
      .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)));
  return changeMember(db, workspaceId, userId, change, role === "owner");
}

export function removeMember(db: Db, workspaceId: string, userId: string): Promise<void> {
  const change = (tx: Db) =>
    tx
      .delete(membership)
      .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)));
  return changeMember(db, workspaceId, userId, change, false);
}
