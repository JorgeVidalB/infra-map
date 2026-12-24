import { randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";

import type { ProviderUser } from "../auth/provider.ts";
import { type Db, violatedConstraint } from "./database.ts";
import {
  appUser,
  type IdentityProvider,
  membership,
  type Role,
  userIdentity,
  workspace,
} from "./schema.ts";
import { withScope } from "./scope.ts";

// Personas y su acceso (ADR-053). Entrar no da acceso a ningún workspace: eso lo da una invitación.

async function findUser(
  db: Db,
  provider: IdentityProvider,
  subject: string,
): Promise<string | undefined> {
  const [row] = await withScope(db, { identitySubject: subject }, (tx) =>
    tx
      .select({ userId: userIdentity.userId })
      .from(userIdentity)
      .where(and(eq(userIdentity.provider, provider), eq(userIdentity.subject, subject))),
  );
  return row?.userId;
}

// Pone al día el correo y el nombre, que pueden cambiar en el proveedor.
async function updateUser(db: Db, userId: string, user: ProviderUser): Promise<void> {
  await withScope(db, { userId }, (tx) =>
    tx
      .update(appUser)
      .set({ email: user.email, name: user.name ?? null })
      .where(eq(appUser.id, userId)),
  );
}

/** La persona de una cuenta del proveedor; la crea la primera vez. Nunca une por correo (U4). */
export async function signInUser(
  db: Db,
  provider: IdentityProvider,
  user: ProviderUser,
): Promise<string> {
  const known = await findUser(db, provider, user.subject);
  if (known !== undefined) {
    await updateUser(db, known, user);
    return known;
  }
  const userId = randomUUID();
  try {
    await withScope(db, { userId }, async (tx) => {
      await tx.insert(appUser).values({ id: userId, email: user.email, name: user.name ?? null });
      await tx.insert(userIdentity).values({ provider, subject: user.subject, userId });
    });
    return userId;
  } catch (error) {
    // Dos primeros logins a la vez: gana uno y el otro usa su persona.
    if (violatedConstraint(error) !== "user_identity_pkey") throw error;
    const winner = await findUser(db, provider, user.subject);
    if (winner === undefined) throw error;
    return winner;
  }
}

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
