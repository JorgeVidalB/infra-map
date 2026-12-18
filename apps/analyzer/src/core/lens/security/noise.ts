/**
 * Ruido de la lente de seguridad (ADR-041): cuándo un secreto genérico es de ejemplo o de
 * desarrollo y baja a `info`. Una forma de proveedor (`error` en `SECRET_SHAPES`) nunca baja.
 */
import type { RepoFile } from "../../repo/reader.ts";
import type { SecretShape } from "../../secrets.ts";
import { isTemplateFile, WORKFLOWS_DIR } from "./files.ts";

/** Dónde aparece el secreto genérico, si es un sitio de ejemplo o de desarrollo. */
export type NoiseContext = "plantilla" | "docker-compose" | "workflow";

/** Compose de cualquier variante, también la de pruebas. */
const COMPOSE_NAME = /^(?:docker-)?compose(?:[.-][\w.-]{0,60})?\.ya?ml$/i;

export function noiseContext(file: RepoFile): NoiseContext | undefined {
  if (isTemplateFile(file.name)) return "plantilla";
  if (COMPOSE_NAME.test(file.name)) return "docker-compose";
  if (file.dir === WORKFLOWS_DIR) return "workflow";
  return undefined;
}

/** `true` si la forma es genérica (no de un proveedor concreto): solo esas pueden ser ruido. */
export function isGenericShape(shape: SecretShape): boolean {
  return shape.severity === "warn";
}

/** Contraseñas de relleno típicas de ejemplos y entornos locales (R3). Se comparan en minúsculas. */
const PLACEHOLDERS: ReadonlySet<string> = new Set([
  "admin",
  "changeit",
  "changeme",
  "dev",
  "example",
  "guest",
  "pass",
  "password",
  "postgres",
  "root",
  "secret",
  "test",
  "user",
  "xxx",
]);

const URL_CREDENTIALS = /:\/\/([^\s/@:]{0,256}):([^\s/@]{1,256})@/g;

/**
 * `true` si todas las URL con usuario y contraseña de la línea llevan una contraseña de relleno,
 * igual al usuario o tomada de una variable (`${DB_PASSWORD}`, `{{ … }}`, `$VAR`).
 */
export function hasOnlyPlaceholderCredentials(line: string): boolean {
  let found = false;
  for (const [, user, password] of line.matchAll(URL_CREDENTIALS)) {
    found = true;
    if (!isPlaceholder(user ?? "", password ?? "")) return false;
  }
  return found;
}

function isPlaceholder(user: string, password: string): boolean {
  const value = password.toLowerCase();
  return (
    PLACEHOLDERS.has(value) ||
    value === user.toLowerCase() ||
    value.startsWith("$") ||
    value.startsWith("{{") ||
    value.startsWith("<")
  );
}
