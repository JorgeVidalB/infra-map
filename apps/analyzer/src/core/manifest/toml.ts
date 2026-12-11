/**
 * Lectura de TOML del repo analizado (tarea 3.5, ADR-017, G1). Es entrada no confiable (ADR-009):
 * - `smol-toml` (TOML 1.0, sin dependencias). Devuelve objetos sin prototipo: una clave
 *   `__proto__` queda como clave propia y no contamina `Object.prototype` (hay test).
 * - Tope propio de 256 KiB, por debajo del 1 MiB de `RepoReader`: un `pyproject.toml` real
 *   ocupa unos pocos KiB, y el parser ha tenido avisos de coste cuadrático (corregidos en 1.9.0).
 *   El análisis es síncrono y el plazo de 60 s no lo corta (ADR-012), así que se acota aquí.
 * - Nunca se propaga el mensaje de error: puede citar el contenido.
 */
import { parse } from "smol-toml";

/** Tamaño máximo, en bytes UTF-8, de un archivo TOML que se parsea. */
export const TOML_MAX_BYTES = 256 * 1024;

/** El contenido como objeto JS, o `undefined` si es demasiado grande o no es TOML válido. */
export function parseToml(text: string): Record<string, unknown> | undefined {
  if (Buffer.byteLength(text, "utf8") > TOML_MAX_BYTES) return undefined;
  try {
    return parse(text);
  } catch {
    // Sintaxis no válida o anidamiento excesivo: el archivo se ignora.
    return undefined;
  }
}
