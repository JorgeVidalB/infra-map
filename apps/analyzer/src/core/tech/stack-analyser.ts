/**
 * `TechCatalog` sobre el catálogo de `@specfy/stack-analyser` (ADR-013). Es el único archivo
 * que importa el paquete. Solo se usa su lista de reglas: nunca `analyser`, `FSProvider` ni sus
 * ids aleatorios.
 */
import { compare } from "../repo/reader.ts";
import {
  normalizePythonName,
  sanitizeDependencyNames,
  type Ecosystem,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "./catalog.ts";
import { PYTHON_EXTRA_DEPENDENCIES, PYTHON_EXTRA_TECHS } from "./python-extra.ts";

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
  const { dependencies, tech } = await import("@specfy/stack-analyser");
  // Su logger (consola) escribe en stdout, que está reservado para el grafo: se silencia.
  const { l } = await import("@specfy/stack-analyser/dist/common/log.js");
  l.level = Number.NEGATIVE_INFINITY;

  const indexed: Readonly<Record<string, TechInfo | undefined>> = tech.indexed;
  const info = (key: string): TechInfo | undefined => {
    const item = Object.hasOwn(indexed, key) ? indexed[key] : undefined;
    if (item) return { key: item.key, name: item.name, type: item.type };
    const extra = Object.hasOwn(PYTHON_EXTRA_TECHS, key) ? PYTHON_EXTRA_TECHS[key] : undefined;
    return extra ? { key, ...extra } : undefined;
  };
  const python = pythonIndex(dependencies.list.python);

  return {
    fromDependencies(ecosystem: Ecosystem, names: Iterable<string>): TechMatch[] {
      const byKey = new Map<string, TechMatch>();
      // De a una dependencia para saber cuál activó cada tecnología (y asociar su versión).
      for (const name of sanitizeDependencyNames(ecosystem, names)) {
        const keys =
          ecosystem === "python"
            ? (python.get(name) ?? [])
            : dependencies.detect([name], ecosystem).keys();
        for (const key of keys) {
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
