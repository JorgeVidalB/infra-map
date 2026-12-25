import { and, count, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { ADMIN_RECOVERY_HOURS, RECOVERY_CODES } from "../domain/limits.ts";
import { newRecoveryCode, recoveryCodeHash } from "../domain/recovery.ts";
import type { Db } from "./database.ts";
import { appUser, membership, recoveryCode, userSession } from "./schema.ts";
import { withScope } from "./scope.ts";

// Recuperar el acceso sin llave (ADR-054, P4): con un código guardado o con uno que da `admin`.

const alive = or(isNull(recoveryCode.expiresAt), gt(recoveryCode.expiresAt, sql`now()`));

function hashOf(code: string): string {
  return recoveryCodeHash(code)!;
}

/** Cambia todos los códigos de la persona por otros. Se devuelven una vez; la base guarda su hash. */
export async function replaceCodes(tx: Db, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
  await tx.delete(recoveryCode).where(eq(recoveryCode.userId, userId));
  await tx.insert(recoveryCode).values(codes.map((code) => ({ userId, codeHash: hashOf(code) })));
  return codes;
}

export function renewCodes(db: Db, userId: string): Promise<string[]> {
  return withScope(db, { userId }, async (tx) => {
    // Bloquea a la persona: dos peticiones a la vez no dejan dos juegos de códigos.
    await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.id, userId)).for("update");
    return replaceCodes(tx, userId);
  });
}

export async function countCodes(db: Db, userId: string): Promise<number> {
  const [row] = await withScope(db, { userId }, (tx) =>
    tx
      .select({ value: count() })
      .from(recoveryCode)
      .where(and(eq(recoveryCode.userId, userId), isNull(recoveryCode.expiresAt))),
  );
  return row?.value ?? 0;
}

/** Gasta un código y cierra todas las sesiones de su persona, que puede haber perdido el equipo. */
export async function useCode(db: Db, typed: string): Promise<string | undefined> {
  const codeHash = recoveryCodeHash(typed);
  if (codeHash === undefined) return undefined;
  const [found] = await withScope(db, { secretHash: codeHash }, (tx) =>
    tx
      .select({ userId: recoveryCode.userId })
      .from(recoveryCode)
      .where(eq(recoveryCode.codeHash, codeHash)),
  );
  if (found === undefined) return undefined;
  const { userId } = found;
  return withScope(db, { userId }, async (tx) => {
    const used = await tx
      .delete(recoveryCode)
      .where(and(eq(recoveryCode.codeHash, codeHash), alive))
      .returning({ userId: recoveryCode.userId });
    if (used.length === 0) return undefined;
    await tx.delete(userSession).where(eq(userSession.userId, userId));
    return userId;
  });
}

/** Miembros de un workspace con ese correo: puede haber más de uno. */
export async function membersByEmail(
  db: Db,
  workspaceId: string,
  email: string,
): Promise<string[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({ userId: membership.userId })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(and(eq(membership.workspaceId, workspaceId), eq(appUser.email, email.toLowerCase()))),
  );
  return rows.map((row) => row.userId);
}

/** Un código de un día para quien perdió llaves y códigos. Solo desde el comando `admin`. */
export async function issueCode(db: Db, userId: string): Promise<string> {
  const code = newRecoveryCode();
  await withScope(db, { userId }, async (tx) => {
    const [user] = await tx.select({ id: appUser.id }).from(appUser).where(eq(appUser.id, userId));
    if (user === undefined) throw new DomainError("not_found");
    // Solo vale el último que se da.
    await tx
      .delete(recoveryCode)
      .where(and(eq(recoveryCode.userId, userId), isNotNull(recoveryCode.expiresAt)));
    await tx.insert(recoveryCode).values({
      userId,
      codeHash: hashOf(code),
      expiresAt: sql`now() + make_interval(hours => ${ADMIN_RECOVERY_HOURS})`,
    });
  });
  return code;
}
