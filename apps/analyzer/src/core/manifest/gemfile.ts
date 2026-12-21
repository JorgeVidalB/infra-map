/**
 * Lectura de `Gemfile` (tarea 6A.3b, ADR-044, M2). Un `Gemfile` es código Ruby: nunca se ejecuta.
 * Se recorre línea a línea buscando solo las formas declarativas habituales:
 *
 * - `gem "nombre", …`: una dependencia, si el nombre pasa `isGemName`. Las restricciones de
 *   versión no se copian (no son versiones exactas) y `Gemfile.lock` no se lee.
 * - `group :development, :test do … end` y la opción `group:`/`groups:` (también con `=>`): una
 *   gema cuyos grupos son todos de desarrollo (`development`, `test`) no cuenta.
 * - `ruby "3.3.0"`: la versión de Ruby, con formato estricto.
 * - Otros bloques (`platforms … do`, `if … end`) solo se siguen para cerrar bien cada `end`.
 *
 * Lo dinámico (`eval_gemfile`, gemas en bucles o variables) no se ve: el resultado es lo que se
 * pudo leer sin ejecutar nada.
 */
import { isGemName, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import { LANGUAGE_VERSION, type AppManifest } from "./app-manifest.ts";

/** Líneas que se miran como mucho: un `Gemfile` real tiene unas pocas decenas o cientos. */
const MAX_LINES = 20_000;

/** Longitud máxima de una línea que se examina: más larga, no es una declaración normal. */
const MAX_LINE_LENGTH = 1000;

/** Grupos de desarrollo de Bundler. */
const DEV_GROUPS: ReadonlySet<string> = new Set(["development", "test"]);

const GEM_LINE = /^gem\s{0,10}\(?\s{0,10}(["'])([^"'\s]{1,100})\1(.*)$/;
const RUBY_LINE = /^ruby\s{0,10}\(?\s{0,10}["']([0-9.]{1,20})["']/;
const GROUP_BLOCK = /^group\s{0,10}\(?(.*?)\)?\s{0,10}do\s{0,10}(?:\|[^|]{0,100}\|)?$/;
const GROUP_OPTION =
  /(?:\bgroups?:|:groups?\s{0,10}=>)\s{0,10}(\[[^\]]{0,500}\]|:[a-z_]{1,50}|["'][a-z_]{1,50}["'])/;
/** Palabras clave que abren un bloque que se cierra con `end` (al principio de la línea). */
const KEYWORD_BLOCK = /^(?:if|unless|case|begin|while|until|def|class|module)\b/;
/** Un bloque `do … end` (al final de la línea, con parámetros opcionales). */
const DO_BLOCK = /\bdo\s{0,10}(?:\|[^|]{0,100}\|)?$/;
const SYMBOL = /[a-z_]{1,50}/g;

export function parseGemfile(text: string): AppManifest {
  const dependencies = new Map<string, string | undefined>();
  let languageVersion: string | undefined;
  /** Grupos de cada bloque abierto (vacío si el bloque no es un `group`). */
  const blocks: string[][] = [];
  for (const raw of text.split("\n", MAX_LINES)) {
    if (raw.length > MAX_LINE_LENGTH) continue;
    const line = stripComment(raw).trim();
    if (line === "") continue;
    if (/^end\b/.test(line)) {
      blocks.pop();
      continue;
    }
    const group = GROUP_BLOCK.exec(line);
    if (group) {
      blocks.push(symbols(group[1] ?? ""));
      continue;
    }
    const gem = GEM_LINE.exec(line);
    if (gem) {
      const name = gem[2] ?? "";
      const inline = symbols(GROUP_OPTION.exec(gem[3] ?? "")?.[1] ?? "");
      const groups = [...blocks.flat(), ...inline];
      const devOnly = groups.length > 0 && groups.every((g) => DEV_GROUPS.has(g));
      if (!devOnly && isGemName(name) && dependencies.size < MAX_DEPENDENCY_NAMES) {
        dependencies.set(name, undefined);
      }
      // `gem "x" do … end` es raro, pero también abre un bloque.
      if (opensBlock(line)) blocks.push([]);
      continue;
    }
    const ruby = RUBY_LINE.exec(line);
    if (ruby) {
      const version = ruby[1] ?? "";
      if (LANGUAGE_VERSION.test(version)) languageVersion = version;
      continue;
    }
    if (opensBlock(line)) blocks.push([]);
  }
  return { isApp: true, languageVersion, dependencies };
}

/** `true` si la línea abre un bloque que se cierra con `end`. */
function opensBlock(line: string): boolean {
  return KEYWORD_BLOCK.test(line) || DO_BLOCK.test(line);
}

/** Símbolos o cadenas de una lista de grupos (`:development, :test` → `development`, `test`). */
function symbols(text: string): string[] {
  return text.match(SYMBOL) ?? [];
}

/** Quita un comentario `#` de final de línea que no está dentro de una cadena. */
function stripComment(line: string): string {
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}
