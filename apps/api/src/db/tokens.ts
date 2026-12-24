import { and, eq, gt, isNull, sql } from "drizzle-orm";

import type { Db } from "./database.ts";
import { apiToken, type TokenScope } from "./schema.ts";
import { withScope } from "./scope.ts";

export interface TokenIdentity {
  readonly tokenId: string;
  readonly workspaceId: string;
  readonly scopes: readonly TokenScope[];
}

// Busca un token activo (sin revocar y sin caducar) por su hash.
export async function findActiveToken(
  db: Db,
  tokenHash: string,
): Promise<TokenIdentity | undefined> {
  const [row] = await withScope(db, { secretHash: tokenHash }, (tx) =>
    tx
      .select({ tokenId: apiToken.id, workspaceId: apiToken.workspaceId, scopes: apiToken.scopes })
      .from(apiToken)
      .where(
        and(
          eq(apiToken.tokenHash, tokenHash),
          isNull(apiToken.revokedAt),
          gt(apiToken.expiresAt, sql`now()`),
        ),
      )
      .limit(1),
  );
  return row;
}

export async function insertToken(
  db: Db,
  values: {
    workspaceId: string;
    name: string;
    tokenHash: string;
    scopes: TokenScope[];
    expiresAt: Date;
  },
): Promise<string> {
  const [row] = await withScope(db, { workspaceId: values.workspaceId }, (tx) =>
    tx.insert(apiToken).values(values).returning({ id: apiToken.id }),
  );
  return row!.id;
}

// Revoca un token del workspace. Devuelve si existía y seguía activo.
export async function revokeToken(db: Db, workspaceId: string, tokenId: string): Promise<boolean> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .update(apiToken)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(apiToken.workspaceId, workspaceId),
          eq(apiToken.id, tokenId),
          isNull(apiToken.revokedAt),
        ),
      )
      .returning({ id: apiToken.id }),
  );
  return rows.length > 0;
}
