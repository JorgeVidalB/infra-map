import { and, asc, count, eq, gt, isNull, sql } from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { DomainError } from "../domain/errors.ts";
import { INVITATION_DAYS, MAX_PENDING_INVITATIONS } from "../domain/limits.ts";
import { type Db, violatedConstraint } from "./database.ts";
import { invitation, membership, type Role, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Invitaciones (ADR-053, L6): un enlace de un solo uso que caduca.

export interface InvitationView {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
  readonly createdAt: string;
  readonly expiresAt: string;
}

const columns = {
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  createdAt: invitation.createdAt,
  expiresAt: invitation.expiresAt,
};

type Row = { [K in keyof typeof columns]: (typeof columns)[K]["_"]["data"] };

function toView(row: Row): InvitationView {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

const alive = and(isNull(invitation.acceptedAt), gt(invitation.expiresAt, sql`now()`));

/** Crea una invitación. El secreto del enlace se devuelve una vez; en la base queda su hash. */
export async function createInvitation(
  db: Db,
  request: { workspaceId: string; email: string; role: Role; invitedBy?: string | undefined },
): Promise<{ invitation: InvitationView; secret: string }> {
  const { workspaceId, role, invitedBy } = request;
  const email = request.email.toLowerCase();
  const secret = randomSecret();
  const row = await withScope(db, { workspaceId }, async (tx) => {
    // Bloquea el workspace: la cuota es exacta.
    const [ws] = await tx
      .select({ id: workspace.id })
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .for("update");
    if (ws === undefined) throw new DomainError("not_found");
    // Invitar otra vez al mismo correo anula el enlace anterior.
    await tx
      .delete(invitation)
      .where(
        and(
          eq(invitation.workspaceId, workspaceId),
          eq(invitation.email, email),
          isNull(invitation.acceptedAt),
        ),
      );
    const [pending] = await tx
      .select({ value: count() })
      .from(invitation)
      .where(and(eq(invitation.workspaceId, workspaceId), alive));
    if ((pending?.value ?? 0) >= MAX_PENDING_INVITATIONS) throw new DomainError("quota_exceeded");
    const [created] = await tx
      .insert(invitation)
      .values({
        workspaceId,
        email,
        role,
        tokenHash: sha256Hex(secret),
        invitedBy: invitedBy ?? null,
        expiresAt: sql`now() + make_interval(days => ${INVITATION_DAYS})`,
      })
      .returning(columns);
    return created!;
  });
  return { invitation: toView(row), secret };
}

/** Las que aún se pueden aceptar. */
export async function listInvitations(db: Db, workspaceId: string): Promise<InvitationView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select(columns)
      .from(invitation)
      .where(and(eq(invitation.workspaceId, workspaceId), alive))
      .orderBy(asc(invitation.email), asc(invitation.id)),
  );
  return rows.map(toView);
}

export async function revokeInvitation(db: Db, workspaceId: string, id: string): Promise<void> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(invitation)
      .where(
        and(
          eq(invitation.workspaceId, workspaceId),
          eq(invitation.id, id),
          isNull(invitation.acceptedAt),
        ),
      )
      .returning({ id: invitation.id }),
  );
  if (rows.length === 0) throw new DomainError("not_found");
}

export interface ReceivedInvitation {
  readonly id: string;
  readonly email: string;
  readonly workspace: { readonly id: string; readonly name: string };
  readonly role: Role;
}

/** La invitación de un enlace. Tener el enlace es la prueba: el correo solo se muestra (ADR-054). */
export async function readInvitation(db: Db, secret: string): Promise<ReceivedInvitation> {
  const tokenHash = sha256Hex(secret);
  const [found] = await withScope(db, { secretHash: tokenHash }, (tx) =>
    tx
      .select({ ...columns, workspaceId: invitation.workspaceId })
      .from(invitation)
      .where(and(eq(invitation.tokenHash, tokenHash), alive)),
  );
  if (found === undefined) throw new DomainError("not_found");
  const [ws] = await withScope(db, { workspaceId: found.workspaceId }, (tx) =>
    tx
      .select({ id: workspace.id, name: workspace.name })
      .from(workspace)
      .where(eq(workspace.id, found.workspaceId)),
  );
  if (ws === undefined) throw new DomainError("not_found");
  return { id: found.id, email: found.email, workspace: ws, role: found.role };
}

/** Gasta la invitación y da acceso, dentro de una transacción con el ámbito de su workspace. */
export async function redeemInvitation(
  tx: Db,
  received: ReceivedInvitation,
  userId: string,
): Promise<void> {
  const workspaceId = received.workspace.id;
  // El `update` vuelve a comprobar que sigue viva: solo la primera petición la gasta.
  const [used] = await tx
    .update(invitation)
    .set({ acceptedAt: sql`now()` })
    .where(and(eq(invitation.workspaceId, workspaceId), eq(invitation.id, received.id), alive))
    .returning({ role: invitation.role });
  if (used === undefined) throw new DomainError("not_found");
  await tx.insert(membership).values({ workspaceId, userId, role: used.role });
}

/** Una persona con cuenta acepta la invitación. Devuelve el workspace. */
export async function acceptInvitation(db: Db, userId: string, secret: string): Promise<string> {
  const received = await readInvitation(db, secret);
  const workspaceId = received.workspace.id;
  try {
    await withScope(db, { workspaceId }, (tx) => redeemInvitation(tx, received, userId));
  } catch (error) {
    // Ya era miembro: conserva su rol y la invitación no se gasta.
    if (violatedConstraint(error) === "membership_pkey") throw new DomainError("already_exists");
    throw error;
  }
  return workspaceId;
}
