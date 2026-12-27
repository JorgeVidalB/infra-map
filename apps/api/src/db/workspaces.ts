import { randomUUID } from "node:crypto";

import { and, count, eq } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { MAX_WORKSPACES_PER_OWNER } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import { appUser, membership, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Alta de un workspace, todavía sin miembros. Solo la usa el comando `admin bootstrap`. El id se
// genera aquí porque RLS solo deja crear el workspace del ámbito en curso.
export async function createWorkspace(db: Db, name: string): Promise<string> {
  const id = randomUUID();
  await withScope(db, { workspaceId: id }, (tx) => tx.insert(workspace).values({ id, name }));
  return id;
}

/** Como `createWorkspace`, con quien lo crea como dueño (ADR-065). Exige su permiso para crearlos. */
export async function createOwnWorkspace(db: Db, userId: string, name: string): Promise<string> {
  const id = randomUUID();
  await withScope(db, { userId, workspaceId: id }, async (tx) => {
    // Bloqueada, dos altas a la vez no pasan del máximo.
    const [user] = await tx
      .select({ allowed: appUser.canCreateWorkspaces })
      .from(appUser)
      .where(eq(appUser.id, userId))
      .for("update");
    if (user?.allowed !== true) throw new DomainError("workspaces_not_allowed");
    const [owned] = await tx
      .select({ value: count() })
      .from(membership)
      .where(and(eq(membership.userId, userId), eq(membership.role, "owner")));
    if ((owned?.value ?? 0) >= MAX_WORKSPACES_PER_OWNER) throw new DomainError("quota_exceeded");
    await tx.insert(workspace).values({ id, name });
    await tx.insert(membership).values({ workspaceId: id, userId, role: "owner" });
  });
  return id;
}

export async function renameWorkspace(db: Db, workspaceId: string, name: string): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx.update(workspace).set({ name }).where(eq(workspace.id, workspaceId)),
  );
}

/** Se lleva sus proyectos, análisis, repositorios, miembros, invitaciones y tokens. */
export async function deleteWorkspace(db: Db, workspaceId: string): Promise<void> {
  await withScope(db, { workspaceId }, (tx) =>
    tx.delete(workspace).where(eq(workspace.id, workspaceId)),
  );
}
