/**
 * Lectura de `composer.json` (tarea 6A.3b, ADR-044, M2): `JSON.parse` estricto sobre texto ya
 * acotado por `RepoReader`, sin ejecutar Composer ni leer `composer.lock`.
 *
 * - `require`: dependencias de ejecución; `require-dev` no cuenta. Solo nombres que pasan
 *   `isComposerName` (los paquetes de plataforma como `php` o `ext-json` quedan fuera).
 * - `require.php`: la versión de PHP, solo si es una restricción simple (`^8.2`, `>=8.1`, `8.3.*`).
 * - Las restricciones de versión de las dependencias no se copian: no son versiones exactas.
 */
import { isComposerName, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import { LANGUAGE_VERSION, isRecord, own, type AppManifest } from "./app-manifest.ts";

/** Restricción simple de la versión de PHP: un operador opcional y una versión. */
const PHP_CONSTRAINT = /^(?:\^|~|>=|=)?\s{0,3}v?(\d{1,3}(?:\.\d{1,3}){0,2})(?:\.\*)?$/;

/** El manifiesto, o `undefined` si no es JSON válido o no es un objeto. */
export function parseComposerJson(text: string): AppManifest | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // El mensaje de error puede citar el contenido: no se propaga.
    return undefined;
  }
  if (!isRecord(json)) return undefined;
  const name = own(json, "name");
  const require = own(json, "require");
  const dependencies = new Map<string, string | undefined>();
  let languageVersion: string | undefined;
  if (isRecord(require)) {
    for (const [dep, constraint] of Object.entries(require)) {
      if (dep === "php" && typeof constraint === "string") {
        const version = PHP_CONSTRAINT.exec(constraint.trim())?.[1];
        if (version !== undefined && LANGUAGE_VERSION.test(version)) languageVersion = version;
        continue;
      }
      if (dependencies.size >= MAX_DEPENDENCY_NAMES) break;
      if (isComposerName(dep)) dependencies.set(dep, undefined);
    }
  }
  return {
    isApp: true,
    name: typeof name === "string" ? name : undefined,
    languageVersion,
    dependencies,
  };
}
