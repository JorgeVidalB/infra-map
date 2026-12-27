/**
 * Los nodos del mapa, para elegir a qué piezas afecta una tarea (ADR-064). Se calcula en el worker, al
 * cargar el grafo: solo el id, el nombre y dónde está cada uno, en el mapa y en el código.
 */
import type { Location, Source } from "@infra-map/graph-schema";
import type { GraphIndex } from "./views.ts";
import { ROOT_VIEW } from "./views.ts";

export interface MapNode {
  id: string;
  name: string;
  parentId: string | undefined;
  /** Su nombre y el de los que lo contienen, sin el sistema. */
  path: string;
  /** Su carpeta o archivo; con varios repositorios, también en cuál. */
  place?: string | undefined;
}

export interface MapNodes {
  /** En el orden del árbol; como mucho `MAP_NODES_MAX`. */
  items: MapNode[];
  /** Están todos los del mapa. */
  complete: boolean;
  /** Los repositorios del mapa: su dirección o, si no se sabe, su nombre. */
  repos: string[];
}

export const MAP_NODES_MAX = 1000;

export function buildMapNodes(
  index: Pick<GraphIndex, "byId">,
  sources: readonly Source[],
): MapNodes {
  const pathOf = (id: string): string[] => {
    const names: string[] = [];
    let node = index.byId.get(id);
    while (node !== undefined) {
      if (node.kind !== "system" || names.length === 0) names.unshift(node.name);
      node = node.parentId === undefined ? undefined : index.byId.get(node.parentId);
    }
    return names;
  };
  // Los de arriba primero: si no caben todos, faltan los más pequeños.
  const nodes = [...index.byId.values()].toSorted((a, b) => a.level - b.level);
  const items = nodes
    .slice(0, MAP_NODES_MAX)
    .map(({ id, name, parentId, location }) => ({
      id,
      name,
      parentId,
      path: pathOf(id).join(" › "),
      place: location && placeOf(location, sources.length > 1),
    }))
    .toSorted((a, b) => a.path.localeCompare(b.path, "es"));
  const repos = sources.map(({ name, url }) => url ?? name);
  return { items, complete: nodes.length <= MAP_NODES_MAX, repos };
}

function placeOf({ repo, path }: Location, manyRepos: boolean): string {
  const place = path === "./" ? "la raíz del repositorio" : path;
  return manyRepos ? `${place} (${repo})` : place;
}

/** Vista del mapa en la que sale un nodo. */
export const viewOf = ({ parentId }: MapNode): string => parentId ?? ROOT_VIEW;

/**
 * Cuántas tareas tiene cada nodo, contando las de lo que lleva dentro. Una tarea con varias piezas cuenta
 * una vez en cada nodo.
 */
export function countByNode(
  { items }: MapNodes,
  tasks: readonly { readonly pieces: readonly { readonly id: string }[] }[],
): ReadonlyMap<string, number> {
  const parents = new Map(items.map((node) => [node.id, node.parentId]));
  const counts = new Map<string, number>();
  for (const { pieces } of tasks) {
    const touched = new Set<string>();
    for (const piece of pieces) {
      let id: string | undefined = piece.id;
      while (id !== undefined && !touched.has(id)) {
        touched.add(id);
        id = parents.get(id);
      }
    }
    for (const id of touched) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
