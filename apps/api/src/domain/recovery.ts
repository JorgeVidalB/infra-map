import { randomInt } from "node:crypto";

import { sha256Hex } from "../auth/secret.ts";

// Códigos de recuperación (ADR-054, P4): 16 símbolos en grupos de 4, para copiarlos a mano. Son 80
// bits al azar, así que basta un SHA-256 para guardarlos y el código solo ya identifica a la persona.

export const RECOVERY_PATH = "/recuperar";

// Base32 de Crockford: sin I, L, O ni U, que se confunden.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 4;
const GROUP_LENGTH = 4;
const NORMALIZED = /^[0-9A-HJKMNP-TV-Z]{16}$/;

function randomGroup(): string {
  return Array.from({ length: GROUP_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}

export function newRecoveryCode(): string {
  return Array.from({ length: GROUPS }, randomGroup).join("-");
}

/** Hash de un código escrito por una persona: da igual mayúsculas, guiones, espacios, O o I. */
export function recoveryCodeHash(typed: string): string | undefined {
  const code = typed
    .toUpperCase()
    .replaceAll(/[\s-]/g, "")
    .replaceAll("O", "0")
    .replaceAll(/[IL]/g, "1");
  return NORMALIZED.test(code) ? sha256Hex(code) : undefined;
}

/** El código va tras `#`, como el de las invitaciones: no llega a ningún registro. */
export function recoveryUrl(webOrigin: string, code: string): string {
  return `${webOrigin}${RECOVERY_PATH}#${code}`;
}
