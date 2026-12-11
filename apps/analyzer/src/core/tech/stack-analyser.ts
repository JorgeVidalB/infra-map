/**
 * `TechCatalog` sobre el catálogo de `@specfy/stack-analyser` (ADR-013). Es el único archivo
 * que importa el paquete. Solo se usa su lista de reglas: nunca `analyser`, `FSProvider` ni sus
 * ids aleatorios.
 */
import { compare } from "../repo/reader.ts";
import {
  sanitizeDependencyNames,
  type Ecosystem,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "./catalog.ts";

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
    return item ? { key: item.key, name: item.name, type: item.type } : undefined;
  };

  return {
    fromDependencies(ecosystem: Ecosystem, names: Iterable<string>): TechMatch[] {
      const byKey = new Map<string, TechMatch>();
      // De a una dependencia para saber cuál activó cada tecnología (y asociar su versión).
      for (const name of sanitizeDependencyNames(ecosystem, names)) {
        for (const key of dependencies.detect([name], ecosystem).keys()) {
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
