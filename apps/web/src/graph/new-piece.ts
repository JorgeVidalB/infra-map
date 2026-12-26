/**
 * Qué sugerir al añadir una pieza (ADR-062, P4): dónde están las demás y qué lenguaje usan sus API. Se
 * calcula en el worker, al cargar el grafo.
 */
import type { Graph } from "@infra-map/graph-schema";

export interface PieceHints {
  /** Carpetas que ya tienen piezas, la que más primero; `""` es la raíz. */
  folders: string[];
  /** Lenguaje de las API del proyecto, si hay alguna con plantilla. */
  apiLanguage: "go" | "python" | undefined;
}

const APP_PREFIX = "app:";
/** Carpetas que se ofrecen como mucho. */
export const FOLDERS_MAX = 20;
const LANGUAGES = new Map<string, "go" | "python">([
  ["golang", "go"],
  ["python", "python"],
]);

/** Los elementos distintos, el más repetido primero y, si empatan, por orden alfabético. */
function byCount<T extends string>(items: readonly T[]): T[] {
  return [...Map.groupBy(items, (item) => item)]
    .toSorted(([a, as], [b, bs]) => bs.length - as.length || (a < b ? -1 : 1))
    .map(([item]) => item);
}

export function buildPieceHints({ nodes }: Pick<Graph, "nodes">): PieceHints {
  const apps = nodes.filter((node) => node.id.startsWith(APP_PREFIX));
  const folders = apps.flatMap(({ id }) => {
    const path = id.slice(APP_PREFIX.length);
    // La pieza de la raíz no dice dónde van las demás.
    if (path === ".") return [];
    return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  });
  const languages = apps
    .filter((node) => node.kind === "backend")
    .flatMap(({ tech = [] }) => {
      const found = tech.map(({ name }) => LANGUAGES.get(name.toLowerCase()));
      return found.find((language) => language !== undefined) ?? [];
    });
  const known = byCount(folders).slice(0, FOLDERS_MAX);
  return {
    folders: known.includes("") ? known : [...known, ""],
    apiLanguage: byCount(languages)[0],
  };
}
