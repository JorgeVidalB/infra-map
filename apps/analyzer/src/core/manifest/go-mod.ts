/**
 * Lectura de `go.mod` (tarea 6A.2, ADR-039, G1): un recorrido línea a línea, sin ejecutar nada.
 *
 * - `module`: la ruta del módulo, solo si es una ruta válida (`isGoModulePath`).
 * - `go`: la versión del lenguaje, con formato estricto.
 * - `require`, suelto o en bloque: las dependencias directas con su versión. Las que llevan
 *   `// indirect` son transitivas y no cuentan. Ninguna ruta llega sin pasar `isGoModulePath`.
 * - `replace`, `exclude`, `retract`, `tool`, `toolchain` y `godebug` se ignoran.
 *
 * Nada del archivo se copia sin un formato estricto; un `go.mod` roto da lo que se pudo leer.
 */
import { isGoModulePath, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";

export interface GoModule {
  /** Ruta del módulo (`example.com/api`). */
  module?: string;
  /** Versión de Go (`1.23`). */
  go?: string;
  /** Dependencias directas: ruta → versión semver sin la `v` (solo si es una versión simple). */
  requires: Map<string, string | undefined>;
}

/** Versión de Go de la directiva `go` (`1.23`, `1.23.4`, `1.24rc1`). */
const GO_VERSION = /^1\.\d{1,3}(?:\.\d{1,3})?(?:(?:rc|beta)\d{1,2})?$/;

/** Versión de un `require`; solo una semver simple se conserva (`v1.10.0` → `1.10.0`). */
const SIMPLE_VERSION = /^v(\d{1,6}\.\d{1,6}\.\d{1,6})$/;

/** Líneas que se miran como mucho: un `go.mod` real tiene unos cientos. */
const MAX_LINES = 20_000;

export function parseGoMod(text: string): GoModule {
  const result: GoModule = { requires: new Map() };
  let block: string | undefined;
  const lines = text.split("\n", MAX_LINES);
  for (const raw of lines) {
    const indirect = /\/\/\s*indirect\b/.test(raw);
    const line = stripComment(raw).trim();
    if (line === "") continue;
    if (block !== undefined) {
      if (line === ")") {
        block = undefined;
        continue;
      }
      if (block === "require" && !indirect) addRequire(result, line);
      continue;
    }
    const [directive = "", ...rest] = line.split(/\s+/);
    const args = rest.join(" ");
    if (args === "(") {
      block = directive;
      continue;
    }
    if (directive === "module") {
      const path = unquote(args);
      if (isGoModulePath(path)) result.module = path;
    } else if (directive === "go") {
      if (GO_VERSION.test(args)) result.go = args;
    } else if (directive === "require" && !indirect) {
      addRequire(result, args);
    }
  }
  return result;
}

function addRequire(result: GoModule, spec: string): void {
  if (result.requires.size >= MAX_DEPENDENCY_NAMES) return;
  const [rawPath = "", version = ""] = spec.split(/\s+/);
  const path = unquote(rawPath);
  if (!isGoModulePath(path) || result.requires.has(path)) return;
  result.requires.set(path, SIMPLE_VERSION.exec(version)?.[1]);
}

/** Quita un comentario `//` de final de línea (en `go.mod` no hay `//` dentro de valores). */
function stripComment(line: string): string {
  const index = line.indexOf("//");
  return index === -1 ? line : line.slice(0, index);
}

function unquote(text: string): string {
  return /^"[^"]*"$/.test(text) ? text.slice(1, -1) : text;
}
