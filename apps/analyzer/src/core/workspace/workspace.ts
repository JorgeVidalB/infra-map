/**
 * Resolución del workspace de un monorepo (tarea 3.3, ADR-015).
 *
 * Los patrones salen de `pnpm-workspace.yaml` (`packages:`) o, si no hay, de `workspaces` en el
 * `package.json` de la raíz. Se comparan con las carpetas que ya están en el índice de
 * `RepoReader`: nunca se recorre el disco a partir de un patrón del repo.
 *
 * La comparación es propia (`globMatch`) y no usa `path.matchesGlob`: con patrones como
 * `*a*a*a*a*a*a*b` su coste crece de forma exponencial y un repo podría colgar el análisis.
 */
import { parseYaml } from "@infra-map/override/yaml";
import type { PackageJson } from "../manifest/package-json.ts";
import type { RepoReader } from "../repo/reader.ts";

/** Patrones máximos que se usan; el resto se ignora. */
export const MAX_WORKSPACE_PATTERNS = 200;
/** Longitud máxima de un patrón. */
export const MAX_PATTERN_LENGTH = 500;
/** Comodines `*` máximos por patrón (defensa adicional; la comparación ya es polinómica). */
export const MAX_PATTERN_STARS = 8;
/**
 * Pasos máximos de comparación en total. La comparación es síncrona (el plazo del análisis no
 * la interrumpe): con patrones y carpetas hostiles se corta aquí, siempre en el mismo punto.
 */
export const MAX_MATCH_STEPS = 20_000_000;

/** Contador de pasos compartido por todas las comparaciones de un `matchMembers`. */
export interface MatchBudget {
  steps: number;
}

/**
 * Caracteres admitidos en un patrón: solo `*` y `**` como comodines. Fuera quedan llaves,
 * corchetes, paréntesis y `?` (expansión de llaves, clases y extglobs no se soportan).
 */
const PATTERN_CHARS = /^[A-Za-z0-9._@/*-]+$/;

export type WorkspaceSource = "pnpm-workspace.yaml" | "package.json";

export interface Workspace {
  /** De dónde salieron los patrones. */
  source: WorkspaceSource;
  /**
   * Carpetas (relativas) de los paquetes miembro. `undefined` si la raíz es un workspace, pero
   * sus patrones no se pudieron leer: entonces se usa la heurística de repos sin workspace (E3).
   */
  members?: ReadonlySet<string>;
}

/**
 * El workspace de la raíz, o `undefined` si el repo no es un monorepo.
 * `packageDirs` son las carpetas con un `package.json` indexado.
 */
export async function resolveWorkspace(
  repo: RepoReader,
  rootManifest: PackageJson | undefined,
  packageDirs: readonly string[],
): Promise<Workspace | undefined> {
  if (repo.has("pnpm-workspace.yaml")) {
    const read = await repo.readText("pnpm-workspace.yaml");
    const patterns = read.ok ? pnpmPatterns(parseYaml(read.text)) : undefined;
    return patterns === undefined
      ? { source: "pnpm-workspace.yaml" }
      : { source: "pnpm-workspace.yaml", members: matchMembers(patterns, packageDirs) };
  }
  if (rootManifest?.hasWorkspaces) {
    return { source: "package.json", members: matchMembers(rootManifest.workspaces, packageDirs) };
  }
  return undefined;
}

/** `packages:` de `pnpm-workspace.yaml`. Sin la clave, pnpm solo incluye la raíz: lista vacía. */
function pnpmPatterns(document: unknown): string[] | undefined {
  // `undefined`: YAML no válido (se usa la heurística). `null`: archivo vacío (solo la raíz).
  if (document === null) return [];
  if (document === undefined || typeof document !== "object" || Array.isArray(document)) {
    return undefined;
  }
  if (!Object.hasOwn(document, "packages")) return [];
  const { packages } = document as { packages?: unknown };
  if (packages === null) return [];
  if (!Array.isArray(packages)) return undefined;
  return packages.filter((p): p is string => typeof p === "string");
}

interface Pattern {
  glob: string;
  negated: boolean;
  /** `glob` partido por `/`. */
  segments: readonly string[];
}

/**
 * Normaliza un patrón: quita `./` inicial y `/` final. Descarta los no válidos: vacíos, largos,
 * absolutos, con `..`, con caracteres fuera de la lista o con demasiados comodines.
 */
export function normalizePattern(raw: string): Pattern | undefined {
  let glob = raw.trim();
  const negated = glob.startsWith("!");
  if (negated) glob = glob.slice(1);
  while (glob.startsWith("./")) glob = glob.slice(2);
  while (glob.endsWith("/")) glob = glob.slice(0, -1);
  if (glob === "" || glob.length > MAX_PATTERN_LENGTH) return undefined;
  if (!PATTERN_CHARS.test(glob) || glob.startsWith("/")) return undefined;
  if (glob.split("/").some((part) => part === ".." || part === "." || part === "")) {
    return undefined;
  }
  if ([...glob].filter((c) => c === "*").length > MAX_PATTERN_STARS) return undefined;
  return { glob, negated, segments: glob.split("/") };
}

/**
 * `true` si la ruta (partida por `/`) cumple el patrón. `**` es un segmento que equivale a cero
 * o más carpetas; `*` dentro de un segmento, a cero o más caracteres. Ningún comodín acepta
 * segmentos que empiezan por `.` (carpetas ocultas), como en pnpm.
 *
 * Programación dinámica sobre segmentos: O(segmentos del patrón × segmentos de la ruta ×
 * coste de `segmentMatch`), sin backtracking exponencial.
 */
export function globMatch(
  pattern: readonly string[],
  path: readonly string[],
  budget: MatchBudget = { steps: MAX_MATCH_STEPS },
): boolean {
  // next[j] = la ruta desde i + 1 cumple el patrón desde j. Se recorre de atrás hacia delante.
  let next: boolean[] = Array.from({ length: pattern.length + 1 }, (_, j) =>
    pattern.slice(j).every((p) => p === "**"),
  );
  for (let i = path.length - 1; i >= 0; i--) {
    const part = path[i] ?? "";
    const current: boolean[] = Array.from({ length: pattern.length + 1 }, () => false);
    for (let j = pattern.length - 1; j >= 0; j--) {
      const segment = pattern[j] ?? "";
      if (segment === "**") {
        // Cero carpetas (saltar el `**`) o una más (consumir `part` y seguir en `**`).
        current[j] = (current[j + 1] ?? false) || (!part.startsWith(".") && (next[j] ?? false));
      } else {
        current[j] = (next[j + 1] ?? false) && segmentMatch(segment, part, budget);
      }
    }
    next = current;
  }
  return next[0] ?? false;
}

/**
 * `*` dentro de un segmento, con el algoritmo de dos punteros: O(largo del patrón × largo del
 * texto) en el peor caso, sin backtracking exponencial. Un `*` no acepta un `.` inicial.
 */
export function segmentMatch(
  pattern: string,
  text: string,
  budget: MatchBudget = { steps: MAX_MATCH_STEPS },
): boolean {
  if (text.startsWith(".") && !pattern.startsWith(".")) return false;
  let p = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (--budget.steps <= 0) return false;
    if (p < pattern.length && pattern[p] !== "*" && pattern[p] === text[t]) {
      p++;
      t++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      mark = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++mark;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

/**
 * Carpetas que cumplen algún patrón positivo y ningún negativo. La raíz nunca es miembro.
 * Si se agota el presupuesto de pasos, las carpetas que faltan no se consideran miembros.
 */
export function matchMembers(
  rawPatterns: readonly string[],
  dirs: readonly string[],
  budget: MatchBudget = { steps: MAX_MATCH_STEPS },
): Set<string> {
  const patterns = rawPatterns
    .slice(0, MAX_WORKSPACE_PATTERNS)
    .map(normalizePattern)
    .filter((p): p is Pattern => p !== undefined);
  const include = patterns.filter((p) => !p.negated);
  const exclude = patterns.filter((p) => p.negated);
  const members = new Set<string>();
  for (const dir of dirs) {
    if (budget.steps <= 0) break;
    if (dir === "") continue;
    const parts = dir.split("/");
    if (!include.some((p) => globMatch(p.segments, parts, budget))) continue;
    if (exclude.some((p) => globMatch(p.segments, parts, budget))) continue;
    // Un resultado obtenido con el presupuesto agotado no es fiable: se descarta y se para.
    if (budget.steps <= 0) break;
    members.add(dir);
  }
  return members;
}

/**
 * Carpetas que no suelen ser apps (E3): pruebas, fixtures, ejemplos y documentación. Se usan
 * solo en repos sin workspace (o con patrones ilegibles). Las carpetas ocultas (`.algo`) tampoco.
 */
export const NON_APP_DIRS: ReadonlySet<string> = new Set([
  "__fixtures__",
  "__tests__",
  "docs",
  "e2e",
  "example",
  "examples",
  "fixtures",
  "test",
  "tests",
]);

/** `true` si la carpeta, en un repo sin workspace, puede ser una app. */
export function isLikelyApp(dir: string): boolean {
  if (dir === "") return true;
  return !dir.split("/").some((part) => part.startsWith(".") || NON_APP_DIRS.has(part));
}
