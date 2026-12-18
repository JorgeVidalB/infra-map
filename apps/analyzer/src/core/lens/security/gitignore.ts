/**
 * Subconjunto de `.gitignore` para saber si un `.env` local está ignorado por git (ADR-041, R5).
 * El analizador no ejecuta `git`: lee los `.gitignore` con `RepoReader` y entiende lo común
 * (`*`, `?`, `**` inicial y final, `/` de anclaje, `/` final de carpeta y `!`). Ante una
 * regla que no entiende (clases `[...]`, demasiados comodines) la descarta: el archivo cuenta como
 * no ignorado y se sigue avisando, que es el lado seguro.
 */
import path from "node:path";
import type { RepoFile, RepoReader } from "../../repo/reader.ts";

/** Límites para no gastar en `.gitignore` enormes ni construir expresiones costosas. */
const MAX_GITIGNORE_BYTES = 64 * 1024;
const MAX_RULES = 1000;
const MAX_PATTERN = 200;
const MAX_WILDCARDS = 8;

export interface IgnoreRule {
  /** Carpeta del `.gitignore` (`""` = raíz, sin `/` final). */
  base: string;
  negate: boolean;
  dirOnly: boolean;
  /** Con `/` al inicio o en medio: se compara con la ruta desde `base`, no con un nombre suelto. */
  anchored: boolean;
  regex: RegExp;
}

/** Reglas de un `.gitignore`, en orden. Las que no se entienden se descartan. */
export function parseGitignore(base: string, text: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const raw of text.split("\n")) {
    if (rules.length >= MAX_RULES) break;
    const rule = parseLine(base, raw.replace(/\r$/, "").trimEnd());
    if (rule) rules.push(rule);
  }
  return rules;
}

function parseLine(base: string, line: string): IgnoreRule | undefined {
  if (line === "" || line.startsWith("#") || line.length > MAX_PATTERN) return undefined;
  const negate = line.startsWith("!");
  let pattern = negate ? line.slice(1) : line;
  if (pattern.startsWith("\\")) pattern = pattern.slice(1);
  const dirOnly = pattern.endsWith("/");
  if (dirOnly) pattern = pattern.slice(0, -1);
  const anchored = pattern.includes("/");
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  if (pattern === "" || /[[\]\\]/.test(pattern)) return undefined;
  if ((pattern.match(/[*?]/g) ?? []).length > MAX_WILDCARDS) return undefined;
  return {
    base,
    negate,
    dirOnly,
    anchored,
    regex: new RegExp(`^${globToRegex(pattern)}$`),
  };
}

function globToRegex(pattern: string): string {
  let source = "";
  let rest = pattern;
  if (rest.startsWith("**/")) {
    source += "(?:.*/)?";
    rest = rest.slice(3);
  }
  const trailingAll = rest.endsWith("/**");
  if (trailingAll) rest = rest.slice(0, -3);
  for (const char of rest) {
    if (char === "*") source += "[^/]*";
    else if (char === "?") source += "[^/]";
    else source += char.replaceAll(/[.+^${}()|]/g, String.raw`\$&`);
  }
  return trailingAll ? `${source}/.*` : source;
}

/**
 * `true` si git ignoraría el archivo según las reglas (de la raíz a lo más profundo; gana la
 * última que coincide). Una carpeta ignorada ignora todo lo que tiene dentro.
 */
export function isIgnored(filePath: string, rules: readonly IgnoreRule[]): boolean {
  let ignored = false;
  for (const rule of rules) {
    if (matches(filePath, rule)) ignored = !rule.negate;
  }
  return ignored;
}

function matches(filePath: string, rule: IgnoreRule): boolean {
  const prefix = rule.base === "" ? "" : `${rule.base}/`;
  if (!filePath.startsWith(prefix)) return false;
  const parts = filePath.slice(prefix.length).split("/");
  // Cada carpeta antecesora y, si la regla no es solo de carpetas, el propio archivo.
  const last = rule.dirOnly ? parts.length - 1 : parts.length;
  for (let i = 1; i <= last; i++) {
    const candidate = rule.anchored ? parts.slice(0, i).join("/") : parts[i - 1]!;
    if (rule.regex.test(candidate)) return true;
  }
  return false;
}

/** Rutas de los archivos que git ignora, leyendo los `.gitignore` de sus carpetas. */
export async function ignoredFiles(
  repo: RepoReader,
  files: readonly RepoFile[],
): Promise<Set<string>> {
  const cache = new Map<string, IgnoreRule[]>();
  const ignored = new Set<string>();
  for (const file of files) {
    const rules: IgnoreRule[] = [];
    for (const dir of ancestors(file.dir)) {
      // oxlint-disable-next-line no-await-in-loop -- en serie: pocos archivos y caché por carpeta
      rules.push(...(await rulesOf(repo, dir, cache)));
    }
    if (isIgnored(file.path, rules)) ignored.add(file.path);
  }
  return ignored;
}

/** `""`, `a`, `a/b`… hasta la carpeta del archivo. */
function ancestors(dir: string): string[] {
  if (dir === "") return [""];
  const parts = dir.split("/");
  return ["", ...parts.map((_, i) => parts.slice(0, i + 1).join("/"))];
}

async function rulesOf(
  repo: RepoReader,
  dir: string,
  cache: Map<string, IgnoreRule[]>,
): Promise<IgnoreRule[]> {
  const cached = cache.get(dir);
  if (cached) return cached;
  const read = await repo.readText(path.posix.join(dir, ".gitignore"), {
    maxBytes: MAX_GITIGNORE_BYTES,
  });
  const rules = read.ok ? parseGitignore(dir, read.text) : [];
  cache.set(dir, rules);
  return rules;
}
