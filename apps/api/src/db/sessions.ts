import { and, eq, gt, lte, ne, or, sql } from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { RECENT_LOGIN_MINUTES, SESSION_IDLE_DAYS, SESSION_MAX_DAYS } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import { userSession } from "./schema.ts";
import { withScope } from "./scope.ts";

// Sesiones de la web (ADR-053, L2): 7 días sin uso y 30 como máximo. Las fechas las pone siempre la
// base, para no depender del reloj de cada instancia.

export interface Session {
  readonly id: string;
  readonly userId: string;
  /** Abierta hace poco: puede cambiar llaves y códigos. */
  readonly recent: boolean;
}

const idleLimit = sql`now() - make_interval(days => ${SESSION_IDLE_DAYS})`;

/** Abre una sesión y devuelve el secreto de la cookie; la base solo guarda su hash. */
export async function createSession(db: Db, userId: string): Promise<string> {
  const secret = randomSecret();
  await withScope(db, { userId }, async (tx) => {
    await tx
      .delete(userSession)
      .where(
        and(
          eq(userSession.userId, userId),
          or(lte(userSession.expiresAt, sql`now()`), lte(userSession.lastUsedAt, idleLimit)),
        ),
      );
    await tx.insert(userSession).values({
      userId,
      sessionHash: sha256Hex(secret),
      expiresAt: sql`now() + make_interval(days => ${SESSION_MAX_DAYS})`,
    });
  });
  return secret;
}

/** La sesión viva de una cookie. Anota el uso como mucho una vez por hora. */
export async function resumeSession(db: Db, secret: string): Promise<Session | undefined> {
  const sessionHash = sha256Hex(secret);
  const [row] = await withScope(db, { secretHash: sessionHash }, (tx) =>
    tx
      .select({
        id: userSession.id,
        userId: userSession.userId,
        recent: sql<boolean>`${userSession.createdAt} > now() - make_interval(mins => ${RECENT_LOGIN_MINUTES})`,
        stale: sql<boolean>`${userSession.lastUsedAt} < now() - interval '1 hour'`,
      })
      .from(userSession)
      .where(
        and(
          eq(userSession.sessionHash, sessionHash),
          gt(userSession.expiresAt, sql`now()`),
          gt(userSession.lastUsedAt, idleLimit),
        ),
      ),
  );
  if (row === undefined) return undefined;
  const { stale, ...session } = row;
  if (stale) {
    await withScope(db, { userId: session.userId }, (tx) =>
      tx
        .update(userSession)
        .set({ lastUsedAt: sql`now()` })
        .where(eq(userSession.id, session.id)),
    );
  }
  return session;
}

export async function deleteSession(db: Db, session: Session): Promise<void> {
  await withScope(db, { userId: session.userId }, (tx) =>
    tx.delete(userSession).where(eq(userSession.id, session.id)),
  );
}

/** Cierra las demás sesiones de la persona. */
export async function deleteOtherSessions(db: Db, session: Session): Promise<void> {
  await withScope(db, { userId: session.userId }, (tx) =>
    tx
      .delete(userSession)
      .where(and(eq(userSession.userId, session.userId), ne(userSession.id, session.id))),
  );
}

export async function deleteAllSessions(db: Db, userId: string): Promise<void> {
  await withScope(db, { userId }, (tx) =>
    tx.delete(userSession).where(eq(userSession.userId, userId)),
  );
}
