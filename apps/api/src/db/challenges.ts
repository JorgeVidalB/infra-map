import { and, eq, gt, lte, sql } from "drizzle-orm";

import { randomSecret, sha256Hex } from "../auth/secret.ts";
import { CHALLENGE_MINUTES } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import { type ChallengePurpose, passkeyChallenge } from "./schema.ts";
import { withScope } from "./scope.ts";

// Retos de las llaves de acceso (ADR-054): caducan a los 5 minutos y sirven una vez.

/** Crea un reto. `userId` es la persona de la llave nueva; al entrar aún no se sabe. */
export async function createChallenge(
  db: Db,
  purpose: ChallengePurpose,
  userId?: string,
): Promise<string> {
  const challenge = randomSecret();
  const challengeHash = sha256Hex(challenge);
  await withScope(db, { secretHash: challengeHash }, async (tx) => {
    await tx.delete(passkeyChallenge).where(lte(passkeyChallenge.expiresAt, sql`now()`));
    await tx.insert(passkeyChallenge).values({
      challengeHash,
      purpose,
      userId: userId ?? null,
      expiresAt: sql`now() + make_interval(mins => ${CHALLENGE_MINUTES})`,
    });
  });
  return challenge;
}

/** Gasta un reto vivo de ese tipo. */
export async function takeChallengeRow(
  db: Db,
  purpose: ChallengePurpose,
  challenge: string,
): Promise<{ userId: string | null } | undefined> {
  const challengeHash = sha256Hex(challenge);
  const [row] = await withScope(db, { secretHash: challengeHash }, (tx) =>
    tx
      .delete(passkeyChallenge)
      .where(
        and(
          eq(passkeyChallenge.challengeHash, challengeHash),
          eq(passkeyChallenge.purpose, purpose),
          gt(passkeyChallenge.expiresAt, sql`now()`),
        ),
      )
      .returning({ userId: passkeyChallenge.userId }),
  );
  return row;
}
