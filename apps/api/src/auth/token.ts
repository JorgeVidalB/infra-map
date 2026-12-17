import { createHash, randomBytes } from "node:crypto";

// Tokens de API (ADR-033, B1): `im_` + 32 bytes aleatorios en base64url (43 caracteres).
// Con 256 bits de entropía basta un SHA-256 para guardarlos: no hay diccionario que probar.
const TOKEN_PREFIX = "im_";
const TOKEN_BYTES = 32;
export const TOKEN_PATTERN = /^im_[A-Za-z0-9_-]{43}$/;
const BEARER_PATTERN = /^Bearer (im_[A-Za-z0-9_-]{43})$/;

export function generateToken(): { token: string; hash: string } {
  const token = TOKEN_PREFIX + randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// Token de una cabecera `Authorization: Bearer im_…`, o `undefined` si no tiene esa forma exacta.
export function bearerToken(header: string | undefined): string | undefined {
  if (header === undefined || header.length > 64) return undefined;
  return BEARER_PATTERN.exec(header)?.[1];
}
