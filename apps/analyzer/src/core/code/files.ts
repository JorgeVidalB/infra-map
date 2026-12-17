/**
 * Qué archivos de código leen las lentes (ADR-027, ADR-028 L3). Solo se decide por la ruta: nada
 * se lee aquí.
 */
import path from "node:path";

/** Lenguajes con gramática (ADR-027, C4; Go desde la 6A.2, ADR-039). */
export type CodeLanguage = "javascript" | "typescript" | "tsx" | "python" | "go";

/** Extensión → gramática. JSX va con la de JavaScript, que ya lo entiende. */
const EXTENSIONS: ReadonlyMap<string, CodeLanguage> = new Map([
  [".js", "javascript"],
  [".jsx", "javascript"],
  [".mjs", "javascript"],
  [".cjs", "javascript"],
  [".ts", "typescript"],
  [".mts", "typescript"],
  [".cts", "typescript"],
  [".tsx", "tsx"],
  [".py", "python"],
  [".go", "go"],
]);

/** Carpetas de tests: lo que hay dentro no describe la comunicación real. */
export const TEST_DIRS: ReadonlySet<string> = new Set(["__tests__", "test", "tests"]);

/** Carpetas de datos de prueba de Go (`go test` las ignora como código). */
const GO_TEST_DATA_DIR = "testdata";

/** Archivos de tests y generados, por su nombre. */
const SKIPPED_NAME = [
  /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  /\.d\.[cm]?ts$/,
  /\.min\.[cm]?js$/,
  /^test_[^/]*\.py$/,
  /_test\.py$/,
  /^conftest\.py$/,
  /_test\.go$/,
];

/**
 * Gramática de un archivo de código que leen las lentes, o `undefined` si no se lee (otra
 * extensión, un test, un archivo generado o una carpeta oculta, como `.semgrep/` o `.github/`).
 */
export function codeLanguage(relPath: string): CodeLanguage | undefined {
  const name = path.posix.basename(relPath);
  const language = EXTENSIONS.get(path.posix.extname(name).toLowerCase());
  if (language === undefined) return undefined;
  if (SKIPPED_NAME.some((pattern) => pattern.test(name))) return undefined;
  const folder = path.posix.dirname(relPath);
  const dirs = folder === "." ? [] : folder.split("/");
  if (dirs.some((dir) => TEST_DIRS.has(dir) || dir === GO_TEST_DATA_DIR || dir.startsWith("."))) {
    return undefined;
  }
  return language;
}

/** Cabecera estándar de un archivo generado en Go (`// Code generated … DO NOT EDIT.`). */
const GENERATED_HEADER = /^\/\/ Code generated .{0,200} DO NOT EDIT\.$/m;

/** Bytes del principio del archivo en los que se busca la cabecera de generado. */
const GENERATED_HEADER_BYTES = 2048;

/**
 * `true` si el archivo dice que es generado (convención de Go, que también usan protoc y otras
 * herramientas): describe a quien lo generó, no la comunicación real. Se salta sin aviso.
 */
export function isGeneratedCode(text: string): boolean {
  return GENERATED_HEADER.test(text.slice(0, GENERATED_HEADER_BYTES));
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
