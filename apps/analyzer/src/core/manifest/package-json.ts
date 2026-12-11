/**
 * Parser de `package.json` (ADR-013, ADR-014). El archivo viene del repo analizado, que es
 * entrada no confiable (ADR-009):
 * - `JSON.parse` estricto sobre texto ya acotado por `RepoReader` (tamaño y presupuesto).
 * - Solo se valida y se usa un subconjunto; un campo con tipo incorrecto se descarta solo.
 * - Los objetos del manifiesto se recorren con `Object.entries` y se pasan a `Map`: claves como
 *   `__proto__` no tienen efecto.
 */
import { Type } from "typebox";
import { Value } from "typebox/value";

const DependencyMap = Type.Record(Type.String(), Type.String());
const Workspaces = Type.Union([
  Type.Array(Type.String()),
  Type.Object({ packages: Type.Optional(Type.Array(Type.String())) }),
]);

const DEPENDENCY_FIELDS = ["dependencies", "peerDependencies", "optionalDependencies"] as const;

export interface PackageJson {
  /** `name` tal cual, si es un string. Quien lo muestre debe validarlo. */
  name?: string;
  /** `dependencies`, `peerDependencies` y `optionalDependencies` (nombre → versión declarada). */
  runtime: ReadonlyMap<string, string>;
  /** `devDependencies`. */
  dev: ReadonlyMap<string, string>;
  /** `true` si declara `workspaces` (raíz de un monorepo npm/yarn/bun). */
  hasWorkspaces: boolean;
  /** Patrones de `workspaces` (lista o `{ packages }`), sin filtrar. Vacío si no hay. */
  workspaces: readonly string[];
  /** `packageManager` tal cual (ej. `pnpm@12.26.0`), si es un string. */
  packageManager?: string;
}

/** Parsea el texto. Devuelve `undefined` si no es JSON válido o no es un objeto. */
export function parsePackageJson(text: string): PackageJson | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // El mensaje de error puede citar el contenido: no se propaga.
    return undefined;
  }
  if (json === null || typeof json !== "object" || Array.isArray(json)) return undefined;
  const fields = json as Record<string, unknown>;
  const field = (key: string): unknown => (Object.hasOwn(fields, key) ? fields[key] : undefined);

  const runtime = new Map<string, string>();
  for (const key of DEPENDENCY_FIELDS) addDependencies(runtime, field(key));
  const dev = new Map<string, string>();
  addDependencies(dev, field("devDependencies"));

  const workspaces = field("workspaces");
  const hasWorkspaces = Value.Check(Workspaces, workspaces);
  const name = field("name");
  const packageManager = field("packageManager");
  return {
    ...(typeof name === "string" ? { name } : {}),
    runtime,
    dev,
    hasWorkspaces,
    workspaces: hasWorkspaces ? workspacePatterns(workspaces) : [],
    ...(typeof packageManager === "string" ? { packageManager } : {}),
  };
}

/** Patrones de un `workspaces` ya validado: la lista, o `packages` en la forma de objeto. */
function workspacePatterns(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((p): p is string => typeof p === "string");
  if (value !== null && typeof value === "object" && Object.hasOwn(value, "packages")) {
    const { packages } = value as { packages?: unknown };
    if (Array.isArray(packages)) return packages.filter((p): p is string => typeof p === "string");
  }
  return [];
}

/** Agrega las dependencias de un campo si es un objeto `nombre → versión`; la primera gana. */
function addDependencies(target: Map<string, string>, value: unknown): void {
  if (!Value.Check(DependencyMap, value)) return;
  for (const [name, version] of Object.entries(value)) {
    if (!target.has(name)) target.set(name, version);
  }
}

/**
 * Rango de versión simple: operador opcional y `x.y.z` con comodines y prerelease
 * (ej. `^19.1.0`, `~5`, `>=2.8.3`, `1.x`, `2.0.0-rc.1`). Nada más: un valor `git+https://`,
 * `file:`, `npm:`, `workspace:` o una URL puede llevar credenciales y nunca va al grafo (ADR-009).
 */
const SAFE_RANGE =
  /^(?:[~^]|[<>]=?|=)?v?\d{1,9}(?:\.(?:\d{1,9}|[xX*])){0,2}(?:-[0-9A-Za-z.]{1,30})?$/;

/** La versión declarada si es un rango simple; si no, `undefined`. */
export function safeVersion(declared: string | undefined): string | undefined {
  if (declared === undefined) return undefined;
  const version = declared.trim();
  return SAFE_RANGE.test(version) ? version : undefined;
}

/** Gestores de paquetes de `packageManager` y su clave en el catálogo. */
const PACKAGE_MANAGERS: Readonly<Record<string, string>> = {
  bun: "bunsh",
  npm: "npm",
  pnpm: "pnpm",
  yarn: "yarn",
};

/**
 * Lee `packageManager` (`pnpm@12.26.0`, con hash opcional tras `+`). Devuelve la clave del
 * catálogo y la versión, o `undefined` si no es un gestor conocido.
 */
export function parsePackageManager(
  value: string | undefined,
): { key: string; version?: string } | undefined {
  const match = /^([a-z]+)@([^+\s]+)(?:\+[0-9A-Za-z.]+)?$/.exec(value?.trim() ?? "");
  const tool = match?.[1];
  if (!tool || !Object.hasOwn(PACKAGE_MANAGERS, tool)) return undefined;
  const key = PACKAGE_MANAGERS[tool];
  if (key === undefined) return undefined;
  const version = safeVersion(match[2]);
  return version === undefined ? { key } : { key, version };
}
