import { createHash, randomBytes } from "node:crypto";

// Secretos aleatorios de 32 bytes en base64url (43 caracteres): sesiones, `state` y PKCE. Con 256
// bits de entropía basta un SHA-256 para guardarlos.
const SECRET_BYTES = 32;
export const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function randomSecret(): string {
  return randomBytes(SECRET_BYTES).toString("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** `code_challenge` de PKCE con S256 (RFC 7636). */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}
