/**
 * `TechCatalog` sobre el catálogo de `@specfy/stack-analyser` (ADR-013). Es el único archivo
 * que importa el paquete. Solo se usa su lista de reglas: nunca `analyser`, `FSProvider` ni sus
 * ids aleatorios.
 */
import { compare } from "../repo/reader.ts";
import {
  goModuleBase,
  isEnvName,
  MAX_DEPENDENCY_NAMES,
  normalizePythonName,
  sanitizeDependencyNames,
  tableKey,
  type Ecosystem,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "./catalog.ts";
import {
  CATALOG_CORRECTIONS,
  CATALOG_EXTRA_TECHS,
  ENV_EXTRA_PREFIXES,
  FRAMEWORK_ENV_PREFIXES,
  TERRAFORM_EXTRA_PROVIDERS,
  TERRAFORM_EXTRA_RESOURCES,
} from "./footprints-extra.ts";
import { GO_EXTRA_DEPENDENCIES, GO_EXTRA_TECHS } from "./go-extra.ts";
import {
  MANIFEST_EXTRA_DEPENDENCIES,
  MANIFEST_EXTRA_TECHS,
  type ManifestExtraEcosystem,
} from "./manifest-extra.ts";
import { PYTHON_EXTRA_DEPENDENCIES, PYTHON_EXTRA_TECHS } from "./python-extra.ts";

/** Tablas propias de tecnologías, en orden de búsqueda tras el catálogo. */
const EXTRA_TECH_TABLES: readonly Readonly<Record<string, Omit<TechInfo, "key">>>[] = [
  PYTHON_EXTRA_TECHS,
  GO_EXTRA_TECHS,
  MANIFEST_EXTRA_TECHS,
  CATALOG_EXTRA_TECHS,
];

let loading: Promise<TechCatalog> | undefined;

/**
 * Carga el catálogo una sola vez y bajo demanda (unos 250 ms): los comandos que no analizan,
 * como `validate` o `--version`, no lo pagan.
 */
export function loadStackAnalyserCatalog(): Promise<TechCatalog> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load(): Promise<TechCatalog> {
  // Registra las reglas (efecto secundario del módulo).
  await import("@specfy/stack-analyser/dist/autoload.js");
  const { dependencies, rules, tech } = await import("@specfy/stack-analyser");
  // Su logger (consola) escribe en stdout, que está reservado para el grafo: se silencia.
  const { l } = await import("@specfy/stack-analyser/dist/common/log.js");
  l.level = Number.NEGATIVE_INFINITY;

  const indexed: Readonly<Record<string, TechInfo | undefined>> = tech.indexed;
  const info = (key: string): TechInfo | undefined => {
    const item = Object.hasOwn(indexed, key) ? indexed[key] : undefined;
    if (item) return { key: item.key, name: item.name, type: item.type };
    const table = EXTRA_TECH_TABLES.find((t) => Object.hasOwn(t, key));
    const extra = table?.[key];
    return extra ? { key, ...extra } : undefined;
  };
  const python = pythonIndex(dependencies.list.python);
  const envPrefixes = envPrefixIndex(rules.list);

  return {
    fromDependencies(ecosystem: Ecosystem, names: Iterable<string>): TechMatch[] {
      const byKey = new Map<string, TechMatch>();
      // De a una dependencia para saber cuál activó cada tecnología (y asociar su versión).
      for (const name of sanitizeDependencyNames(ecosystem, names)) {
        const keys =
          ecosystem === "python"
            ? (python.get(name) ?? [])
            : ecosystem === "golang"
              ? goKeys(name, dependencies.detect([name], ecosystem).keys())
              : ecosystem === "terraform"
                ? terraformKeys(name, dependencies.detect([name], ecosystem).keys())
                : ecosystem === "terraform.resource"
                  ? resourceKeys(name, dependencies.detect([name], ecosystem).keys())
                  : ecosystem === "maven" || ecosystem === "nuget"
                    ? // Sin reglas en el catálogo: solo cuenta la tabla propia (ADR-045).
                      manifestKeys(ecosystem, name, [])
                    : isManifestExtra(ecosystem)
                      ? manifestKeys(ecosystem, name, dependencies.detect([name], ecosystem).keys())
                      : dependencies.detect([name], ecosystem).keys();
        for (const key of corrected(ecosystem, name, keys)) {
          if (byKey.has(key)) continue;
          const item = info(key);
          if (item) byKey.set(key, { ...item, dependency: name });
        }
      }
      return [...byKey.values()].toSorted((a, b) => compare(a.key, b.key));
    },
    fromEnvNames(names: Iterable<string>): TechMatch[] {
      const byKey = new Map<string, TechMatch>();
      const valid = [...new Set([...names].filter((n) => isEnvName(n)))].toSorted(compare);
      for (const name of valid.slice(0, MAX_DEPENDENCY_NAMES)) {
        for (const key of envKeys(name, envPrefixes)) {
          if (byKey.has(key)) continue;
          const item = info(key);
          if (item) byKey.set(key, { ...item, dependency: name });
        }
      }
      return [...byKey.values()].toSorted((a, b) => compare(a.key, b.key));
    },
    byKey: info,
  };
}

/** Claves con las correcciones de `CATALOG_CORRECTIONS` aplicadas, sin repetir. */
export function corrected(ecosystem: Ecosystem, name: string, keys: Iterable<string>): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const fix = CATALOG_CORRECTIONS.find(
      (c) => c.ecosystem === ecosystem && c.from === key && c.dependency.test(name),
    );
    const next = fix?.to ?? key;
    if (!out.includes(next)) out.push(next);
  }
  return out;
}

/** Claves de un módulo de Go: las del catálogo más la de `go-extra.ts`, si la hay. */
function goKeys(name: string, fromCatalog: Iterable<string>): string[] {
  const keys = [...fromCatalog];
  const base = goModuleBase(name);
  const extra = Object.hasOwn(GO_EXTRA_DEPENDENCIES, base)
    ? GO_EXTRA_DEPENDENCIES[base]
    : undefined;
  if (extra !== undefined && !keys.includes(extra)) keys.push(extra);
  return keys;
}

function isManifestExtra(ecosystem: Ecosystem): ecosystem is ManifestExtraEcosystem {
  return Object.hasOwn(MANIFEST_EXTRA_DEPENDENCIES, ecosystem);
}

/** Claves de una dependencia de PHP, Ruby, Rust, Maven o NuGet: las del catálogo más la de la tabla propia. */
function manifestKeys(
  ecosystem: ManifestExtraEcosystem,
  name: string,
  fromCatalog: Iterable<string>,
): string[] {
  const keys = [...fromCatalog];
  const table = MANIFEST_EXTRA_DEPENDENCIES[ecosystem];
  const key = tableKey(ecosystem, name);
  const extra = Object.hasOwn(table, key) ? table[key] : undefined;
  if (extra !== undefined && !keys.includes(extra)) keys.push(extra);
  return keys;
}

/** Claves de un proveedor de Terraform: las del catálogo más la de la tabla propia, si la hay. */
function terraformKeys(name: string, fromCatalog: Iterable<string>): string[] {
  const keys = [...fromCatalog];
  const extra = Object.hasOwn(TERRAFORM_EXTRA_PROVIDERS, name)
    ? TERRAFORM_EXTRA_PROVIDERS[name]
    : undefined;
  if (extra !== undefined && !keys.includes(extra)) keys.push(extra);
  return keys;
}

/** Claves de un tipo de recurso de Terraform: las del catálogo más las de la tabla propia. */
function resourceKeys(name: string, fromCatalog: Iterable<string>): string[] {
  const keys = [...fromCatalog];
  for (const [prefix, key] of Object.entries(TERRAFORM_EXTRA_RESOURCES)) {
    if (name.startsWith(prefix) && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** Longitud mínima de un prefijo de variable (ADR-040, H3): `DD_` o `S3_` dirían demasiado poco. */
export const MIN_ENV_PREFIX_LENGTH = 4;

/** Prefijo de variable de entorno → claves de tecnología (catálogo y tabla propia). */
export function envPrefixIndex(
  list: readonly { tech: string; dotenv?: readonly string[] | undefined }[],
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const add = (prefix: string, key: string) => {
    if (prefix.length < MIN_ENV_PREFIX_LENGTH) return;
    const keys = index.get(prefix) ?? [];
    if (!keys.includes(key)) keys.push(key);
    index.set(prefix, keys);
  };
  for (const rule of list) for (const prefix of rule.dotenv ?? []) add(prefix, rule.tech);
  for (const [prefix, key] of Object.entries(ENV_EXTRA_PREFIXES)) add(prefix, key);
  return index;
}

/**
 * Claves que delata un nombre de variable. Un prefijo acabado en `_` cuenta si el nombre empieza
 * por él; uno sin `_` final (`MISTRAL`, `GOOGLE_APPLICATION_CREDENTIALS`) solo si el nombre es
 * igual o sigue con `_`: así `MATOMO` no reconoce `MATOMOX`.
 */
export function envKeys(name: string, index: ReadonlyMap<string, readonly string[]>): string[] {
  // Sin el prefijo del framework (`VITE_POSTHOG_KEY` → `POSTHOG_KEY`); el más largo primero.
  const framework = FRAMEWORK_ENV_PREFIXES.filter(
    (p) => name.startsWith(p) && name.length > p.length,
  ).toSorted((a, b) => b.length - a.length)[0];
  const bare = framework === undefined ? name : name.slice(framework.length);
  const keys: string[] = [];
  for (const [prefix, techs] of index) {
    const matches = prefix.endsWith("_")
      ? bare.startsWith(prefix)
      : bare === prefix || bare.startsWith(`${prefix}_`);
    if (!matches) continue;
    for (const key of techs) if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** Una regla de dependencia del catálogo: expresión regular → clave de tecnología. */
interface DependencyRule {
  match: RegExp;
  tech: string;
}

/** Regla que es un nombre literal (`^django$`), como todas las reglas Python del catálogo. */
const LITERAL_RULE = /^\^([A-Za-z0-9._-]+)\$$/;

/**
 * Índice de nombres de PyPI normalizados (PEP 503) → claves de tecnología. El catálogo compara
 * con mayúsculas y guiones exactos (`SQLAlchemy`, `sentry_sdk`); en un `requirements.txt` el
 * mismo paquete puede escribirse `sqlalchemy` o `sentry-sdk`. Se suman las reglas propias de
 * `python-extra.ts`. Las reglas que no son un nombre literal se ignoran (hoy no hay ninguna).
 */
export function pythonIndex(rules: readonly DependencyRule[]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const add = (name: string, key: string) => {
    const normalized = normalizePythonName(name);
    const keys = index.get(normalized) ?? [];
    if (!keys.includes(key)) keys.push(key);
    index.set(normalized, keys);
  };
  for (const rule of rules) {
    const literal = LITERAL_RULE.exec(rule.match.source)?.[1];
    if (literal !== undefined) add(literal, rule.tech);
  }
  for (const [name, key] of Object.entries(PYTHON_EXTRA_DEPENDENCIES)) add(name, key);
  return index;
}
