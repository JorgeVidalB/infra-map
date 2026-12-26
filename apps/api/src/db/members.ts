import { and, asc, count, eq } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import type { Db } from "./database.ts";
import { appUser, membership, projectTask, type Role, workspace } from "./schema.ts";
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
// dejarlo sin ninguno. Necesita una transacción con el ámbito de ese workspace.
async function lockForChange(
  tx: Db,
  workspaceId: string,
  userId: string,
  keepsOwner: boolean,
): Promise<void> {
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
  if (member.role !== "owner" || keepsOwner) return;
  const [owners] = await tx
    .select({ value: count() })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.role, "owner")));
  if ((owners?.value ?? 0) <= 1) throw new DomainError("last_owner");
}

export function setMemberRole(
  db: Db,
  workspaceId: string,
  userId: string,
  role: Role,
): Promise<void> {
  return withScope(db, { workspaceId }, async (tx) => {
    await lockForChange(tx, workspaceId, userId, role === "owner");
    await tx
      .update(membership)
      .set({ role })
      .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)));
  });
}

/** Como `removeMember`, dentro de una transacción que ya tiene el ámbito del workspace. */
export async function removeFrom(tx: Db, workspaceId: string, userId: string): Promise<void> {
  await lockForChange(tx, workspaceId, userId, false);
  await tx
    .delete(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)));
  // Después, para ver también la tarea que se le asignó mientras tanto.
  await tx
    .update(projectTask)
    .set({ assigneeId: null })
    .where(and(eq(projectTask.workspaceId, workspaceId), eq(projectTask.assigneeId, userId)));
}

export function removeMember(db: Db, workspaceId: string, userId: string): Promise<void> {
  return withScope(db, { workspaceId }, (tx) => removeFrom(tx, workspaceId, userId));
}
