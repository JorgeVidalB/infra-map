import { generateToken } from "../auth/token.ts";
import type { Db } from "../db/database.ts";
import { TOKEN_SCOPES, type TokenScope } from "../db/schema.ts";
import { insertToken } from "../db/tokens.ts";
import { TOKEN_DEFAULT_DAYS, TOKEN_MAX_DAYS } from "./limits.ts";

// Alta de tokens (ADR-033, B1 y B2). Solo se guarda el hash; el token se devuelve una vez.

const DAY_MS = 24 * 60 * 60 * 1000;

export class TokenRequestError extends Error {
  override name = "TokenRequestError";
}

export function parseScopes(value: string): TokenScope[] {
  const scopes = [...new Set(value.split(","))];
  const valid = scopes.filter((scope): scope is TokenScope =>
    (TOKEN_SCOPES as readonly string[]).includes(scope),
  );
  if (valid.length === 0 || valid.length !== scopes.length) {
    throw new TokenRequestError(`los permisos deben ser ${TOKEN_SCOPES.join(" y/o ")}`);
  }
  return valid;
}

export function parseDays(value: string | undefined): number {
  if (value === undefined) return TOKEN_DEFAULT_DAYS;
  const days = /^[0-9]{1,3}$/.test(value) ? Number(value) : Number.NaN;
  if (!(days >= 1 && days <= TOKEN_MAX_DAYS)) {
    throw new TokenRequestError(`la caducidad debe ser de 1 a ${TOKEN_MAX_DAYS} días`);
  }
  return days;
}

export async function createToken(
  db: Db,
  request: { workspaceId: string; name: string; scopes: TokenScope[]; days: number; now?: Date },
): Promise<{ tokenId: string; token: string; expiresAt: Date }> {
  const { token, hash } = generateToken();
  const expiresAt = new Date((request.now ?? new Date()).getTime() + request.days * DAY_MS);
  const tokenId = await insertToken(db, {
    workspaceId: request.workspaceId,
    name: request.name,
    tokenHash: hash,
    scopes: request.scopes,
    expiresAt,
  });
  return { tokenId, token, expiresAt };
}
