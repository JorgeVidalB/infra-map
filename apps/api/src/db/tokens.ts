import { and, asc, count, eq, gt, isNull, sql } from "drizzle-orm";

import { DomainError } from "../domain/errors.ts";
import { MAX_TOKENS_PER_WORKSPACE } from "../domain/limits.ts";

import type { Db } from "./database.ts";
import { apiToken, type TokenScope, workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

export interface TokenIdentity {
  readonly tokenId: string;
  readonly workspaceId: string;
  readonly scopes: readonly TokenScope[];
}

const ACTIVE = and(isNull(apiToken.revokedAt), gt(apiToken.expiresAt, sql`now()`));

// Busca un token activo (sin revocar y sin caducar) por su hash.
export async function findActiveToken(
  db: Db,
  tokenHash: string,
): Promise<TokenIdentity | undefined> {
  const [row] = await withScope(db, { secretHash: tokenHash }, (tx) =>
    tx
      .select({ tokenId: apiToken.id, workspaceId: apiToken.workspaceId, scopes: apiToken.scopes })
      .from(apiToken)
      .where(and(eq(apiToken.tokenHash, tokenHash), ACTIVE))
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
  const { workspaceId } = values;
  return withScope(db, { workspaceId }, async (tx) => {
    // Bloquea el workspace: la cuota es exacta.
    await tx
      .select({ id: workspace.id })
      .from(workspace)
      .where(eq(workspace.id, workspaceId))
      .for("update");
    const [active] = await tx
      .select({ value: count() })
      .from(apiToken)
      .where(and(eq(apiToken.workspaceId, workspaceId), ACTIVE));
    if ((active?.value ?? 0) >= MAX_TOKENS_PER_WORKSPACE) throw new DomainError("quota_exceeded");
    const [row] = await tx.insert(apiToken).values(values).returning({ id: apiToken.id });
    return row!.id;
  });
}

export interface TokenView {
  readonly id: string;
  readonly name: string;
  readonly scopes: TokenScope[];
  readonly createdAt: string;
  readonly expiresAt: string;
}

/** Los tokens activos, sin su valor (la base solo tiene el hash). */
export async function listTokens(db: Db, workspaceId: string): Promise<TokenView[]> {
  const rows = await withScope(db, { workspaceId }, (tx) =>
    tx
      .select({
        id: apiToken.id,
        name: apiToken.name,
        scopes: apiToken.scopes,
        createdAt: apiToken.createdAt,
        expiresAt: apiToken.expiresAt,
      })
      .from(apiToken)
      .where(and(eq(apiToken.workspaceId, workspaceId), ACTIVE))
      .orderBy(asc(apiToken.name), asc(apiToken.id)),
  );
  return rows.map(({ createdAt, expiresAt, ...rest }) =>
    Object.assign(rest, {
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    }),
  );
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
