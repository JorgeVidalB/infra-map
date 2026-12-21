/**
 * Qué archivos de código leen las lentes (ADR-027, ADR-028 L3). Solo se decide por la ruta: nada
 * se lee aquí.
 */
import path from "node:path";
import { CODE_LANGUAGES, LANGUAGE_SPECS, type CodeLanguage } from "./languages.ts";

/** Extensión → lenguaje, sacado del registro. */
const EXTENSIONS: ReadonlyMap<string, CodeLanguage> = new Map(
  CODE_LANGUAGES.flatMap((language) =>
    LANGUAGE_SPECS[language].extensions.map((ext) => [ext, language] as const),
  ),
);

/** Carpetas de tests: lo que hay dentro no describe la comunicación real. */
export const TEST_DIRS: ReadonlySet<string> = new Set(["__tests__", "test", "tests"]);

/**
 * Gramática de un archivo de código que leen las lentes, o `undefined` si no se lee (otra
 * extensión, un test, un archivo generado o una carpeta oculta, como `.semgrep/` o `.github/`).
 */
export function codeLanguage(relPath: string): CodeLanguage | undefined {
  const name = path.posix.basename(relPath);
  const language = EXTENSIONS.get(path.posix.extname(name).toLowerCase());
  if (language === undefined) return undefined;
  const spec = LANGUAGE_SPECS[language];
  if (spec.skippedNames.some((pattern) => pattern.test(name))) return undefined;
  const folder = path.posix.dirname(relPath);
  const dirs = folder === "." ? [] : folder.split("/");
  const skipped = (dir: string) =>
    TEST_DIRS.has(dir) ||
    spec.skippedDirs.some((pattern) => pattern.test(dir)) ||
    dir.startsWith(".");
  if (dirs.some(skipped)) return undefined;
  return language;
}

/** Bytes del principio del archivo en los que se busca la cabecera de generado. */
const GENERATED_HEADER_BYTES = 2048;

/**
 * `true` si el archivo dice que es generado, con alguna cabecera de su lenguaje: describe a quien
 * lo generó, no la comunicación real. Se salta sin aviso.
 */
export function isGeneratedCode(text: string, language: CodeLanguage): boolean {
  const head = text.slice(0, GENERATED_HEADER_BYTES);
  return LANGUAGE_SPECS[language].generatedHeaders.some((pattern) => pattern.test(head));
}

/** Longitud de línea a partir de la cual un archivo se considera minificado o generado. */
export const MAX_LINE_LENGTH = 1000;

/** `true` si alguna línea pasa de `MAX_LINE_LENGTH` caracteres. Recorrido lineal. */
export function hasLongLine(text: string): boolean {
  let start = 0;
  while (start < text.length) {
    const end = text.indexOf("\n", start);
    const stop = end === -1 ? text.length : end;
    if (stop - start > MAX_LINE_LENGTH) return true;
    start = stop + 1;
  }
  return false;
}
