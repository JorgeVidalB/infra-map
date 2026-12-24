import { and, asc, count, eq, sql } from "drizzle-orm";

import type { StoredKey, VerifiedKey } from "../auth/webauthn.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_PASSKEYS_PER_USER } from "../domain/limits.ts";
import { type Db, violatedConstraint } from "./database.ts";
import { appUser, passkey } from "./schema.ts";
import { withScope } from "./scope.ts";

// Llaves de acceso de una persona (ADR-054). Siempre le queda al menos una.

export interface PasskeyView {
  readonly id: string;
  readonly name: string;
  readonly backedUp: boolean;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
}

const KEY_COLUMNS = {
  credentialId: passkey.credentialId,
  publicKey: passkey.publicKey,
  counter: passkey.counter,
  transports: passkey.transports,
};

export async function findPasskey(
  db: Db,
  credentialId: string,
): Promise<(StoredKey & { id: string; userId: string }) | undefined> {
  const [row] = await withScope(db, { credentialId }, (tx) =>
    tx
      .select({ ...KEY_COLUMNS, id: passkey.id, userId: passkey.userId })
      .from(passkey)
      .where(eq(passkey.credentialId, credentialId)),
  );
  return row;
}

export async function recordUse(
  db: Db,
  key: { id: string; userId: string },
  use: { counter: number; backedUp: boolean },
): Promise<void> {
  await withScope(db, { userId: key.userId }, (tx) =>
    tx
      .update(passkey)
      .set({ ...use, lastUsedAt: sql`now()` })
      .where(eq(passkey.id, key.id)),
  );
}

export async function listPasskeys(db: Db, userId: string): Promise<PasskeyView[]> {
  const rows = await withScope(db, { userId }, (tx) =>
    tx
      .select({
        id: passkey.id,
        name: passkey.name,
        backedUp: passkey.backedUp,
        createdAt: passkey.createdAt,
        lastUsedAt: passkey.lastUsedAt,
      })
      .from(passkey)
      .where(eq(passkey.userId, userId))
      .orderBy(asc(passkey.createdAt), asc(passkey.id)),
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    backedUp: row.backedUp,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }));
}

/** Las llaves que el dispositivo no debe repetir. */
export async function storedKeys(db: Db, userId: string): Promise<StoredKey[]> {
  return withScope(db, { userId }, (tx) =>
    tx.select(KEY_COLUMNS).from(passkey).where(eq(passkey.userId, userId)),
  );
}

export function insertPasskey(tx: Db, userId: string, name: string, key: VerifiedKey) {
  return tx.insert(passkey).values({
    userId,
    name,
    credentialId: key.credentialId,
    publicKey: key.publicKey,
    counter: key.counter,
    transports: [...key.transports],
    backedUp: key.backedUp,
  });
}

// Bloquea a la persona mientras se cuentan sus llaves: el máximo y el mínimo son exactos.
async function countLocked(tx: Db, userId: string): Promise<number> {
  await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.id, userId)).for("update");
  const [row] = await tx.select({ value: count() }).from(passkey).where(eq(passkey.userId, userId));
  return row?.value ?? 0;
}

export async function addPasskey(
  db: Db,
  userId: string,
  name: string,
  key: VerifiedKey,
): Promise<void> {
  try {
    await withScope(db, { userId }, async (tx) => {
      if ((await countLocked(tx, userId)) >= MAX_PASSKEYS_PER_USER) {
        throw new DomainError("quota_exceeded");
      }
      await insertPasskey(tx, userId, name, key);
    });
  } catch (error) {
    if (violatedConstraint(error) === "passkey_credential_id_key") {
      throw new DomainError("already_exists");
    }
    throw error;
  }
}

export async function deletePasskey(db: Db, userId: string, id: string): Promise<void> {
  await withScope(db, { userId }, async (tx) => {
    const total = await countLocked(tx, userId);
    const removed = await tx
      .delete(passkey)
      .where(and(eq(passkey.userId, userId), eq(passkey.id, id)))
      .returning({ id: passkey.id });
    if (removed.length === 0) throw new DomainError("not_found");
    // El error deshace el borrado.
    if (total === 1) throw new DomainError("last_passkey");
  });
}
