/**
 * Qué archivos de configuración lee la lente de seguridad para buscar secretos (ADR-029, S2).
 * Solo se decide por la ruta. El código lo elige `codeLanguage` (`code/files.ts`).
 */
import path from "node:path";
import type { RepoFile } from "../../repo/reader.ts";
import { TEST_DIRS } from "../../code/files.ts";

/** Extensiones de configuración en texto. */
const CONFIG_EXTENSIONS: ReadonlySet<string> = new Set([
  ".cfg",
  ".conf",
  ".ini",
  ".json",
  ".properties",
  ".toml",
  ".yaml",
  ".yml",
]);

/** Lockfiles y otros generados: muchas series aleatorias (hashes) y ningún secreto propio. */
const GENERATED_NAMES: ReadonlySet<string> = new Set([
  "composer.lock",
  "npm-shrinkwrap.json",
  "package-lock.json",
  "pnpm-lock.yaml",
]);

/** Carpetas de pruebas y datos de ejemplo: sus secretos son falsos a propósito. */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
  ...TEST_DIRS,
  "__fixtures__",
  "__mocks__",
  "fixtures",
  "testdata",
]);

/** Única carpeta oculta que se lee: los workflows de GitHub Actions. */
export const WORKFLOWS_DIR = ".github/workflows";

/** Sufijos de un `.env` que es una plantilla (`.env.example`), no una configuración local. */
const ENV_TEMPLATE_SUFFIXES: ReadonlySet<string> = new Set([
  "defaults",
  "dist",
  "example",
  "sample",
  "template",
]);

/** `true` si la lente lee el archivo como configuración para buscar secretos. */
export function isConfigFile(file: RepoFile): boolean {
  const dirs = file.dir === "" ? [] : file.dir.split("/");
  if (dirs.some((dir) => SKIPPED_DIRS.has(dir))) return false;
  const hidden = dirs.some((dir) => dir.startsWith("."));
  if (hidden && file.dir !== WORKFLOWS_DIR) return false;
  const name = file.name;
  if (isEnvFile(name)) return true;
  if (GENERATED_NAMES.has(name)) return false;
  if (name === "Dockerfile" || name.startsWith("Dockerfile.") || name.endsWith(".dockerfile")) {
    return true;
  }
  return CONFIG_EXTENSIONS.has(path.posix.extname(name).toLowerCase());
}

/** `.env` o `.env.<algo>`. */
export function isEnvFile(name: string): boolean {
  return name === ".env" || name.startsWith(".env.");
}

/** `.env` con valores locales (no una plantilla como `.env.example`). */
export function isLocalEnvFile(name: string): boolean {
  if (!isEnvFile(name)) return false;
  const suffix = name.slice(".env.".length).toLowerCase();
  return name === ".env" || !ENV_TEMPLATE_SUFFIXES.has(suffix);
}

/**
 * Plantilla por el nombre (ADR-041, R2): `.env.example`, `config.sample.yaml`,
 * `compose.template.yml`. Cualquier parte tras el primer punto con un sufijo de plantilla.
 */
export function isTemplateFile(name: string): boolean {
  return name
    .toLowerCase()
    .split(".")
    .slice(1)
    .some((part) => ENV_TEMPLATE_SUFFIXES.has(part));
}
