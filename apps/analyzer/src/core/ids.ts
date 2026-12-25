/**
 * Ids deterministas (ADR-012): el mismo repo produce siempre los mismos ids.
 * Formato `parte:parte`, con los caracteres que admite el contrato (`[A-Za-z0-9._:/@-]`).
 */
import { createHash } from "node:crypto";
import { ID_MAX_LENGTH } from "@infra-map/graph-schema";
import { SYSTEM_NODE_ID } from "@infra-map/override";

const INVALID = /[^A-Za-z0-9._:/@-]+/g;

/** Id del nodo sistema (nivel 1) que crea el ensamblador. */
export const ROOT_ID = SYSTEM_NODE_ID;

/**
 * Construye un id a partir de partes (ej. `makeId("app", "apps/web")` → `app:apps/web`).
 * Sustituye caracteres no válidos por `-`; si pasa de 200 caracteres, recorta y agrega un hash
 * del id completo para que siga siendo único.
 */
export function makeId(...parts: string[]): string {
  if (parts.length === 0) throw new Error("makeId necesita al menos una parte");
  const raw = parts.join(":");
  let id = raw.replace(INVALID, "-");
  if (!/^[A-Za-z0-9]/.test(id)) id = `x${id}`;
  if (id.length <= ID_MAX_LENGTH) return id;
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  return `${id.slice(0, ID_MAX_LENGTH - hash.length - 1)}-${hash}`;
}
