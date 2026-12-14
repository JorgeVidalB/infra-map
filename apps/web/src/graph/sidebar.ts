/**
 * Datos de la barra lateral (tarea 4.5, ADR-025): repositorios analizados y stack detectado.
 *
 * Los calcula el Web Worker una sola vez al cargar el grafo y viajan dentro de `GraphInfo` (B4):
 * no cambian al navegar. Es lógica pura, sin React: se prueba en Node.
 *
 * - **Repositorios** (B2): los de `analysis.sources`, en su orden, con cuántos nodos están ubicados
 *   en cada uno. La URL se copia tal cual; quien la pinta la pasa por `safeUrl` (ADR-009).
 * - **Stack** (B3): las tecnologías de todos los nodos, agrupadas por nombre sin distinguir
 *   mayúsculas. Cuenta nodos, no apariciones. La versión solo se da si todos los nodos coinciden.
 *   Como mucho `MAX_STACK` entradas: el mensaje al hilo principal no crece con un grafo hostil.
 */
import type { Graph } from "@infra-map/graph-schema";

/** Tope de tecnologías distintas que se envían al hilo principal (B4). */
export const MAX_STACK = 500;

export interface SidebarRepo {
  name: string;
  url?: string;
  ref?: string;
  /** SHA corto (7 caracteres). */
  commit?: string;
  /** Nodos con `location.repo` igual a este repo. */
  nodeCount: number;
}

export interface StackEntry {
  /** Nombre tal como aparece la primera vez. */
  name: string;
  /** Solo si todos los nodos que la usan declaran la misma versión. */
  version?: string;
  /** Nodos que la usan. */
  nodeCount: number;
}

export interface SidebarData {
  repos: SidebarRepo[];
  /** Por número de nodos (de más a menos) y luego por nombre. */
  stack: StackEntry[];
  /** Tecnologías distintas que no caben en `stack`. */
  stackOmitted: number;
}

interface StackGroup {
  name: string;
  versions: Set<string | undefined>;
  nodeCount: number;
}

function byUse(a: StackEntry, b: StackEntry): number {
  return b.nodeCount - a.nodeCount || a.name.localeCompare(b.name, "es");
}

function toEntry(group: StackGroup): StackEntry {
  const [only] = group.versions;
  const version = group.versions.size === 1 ? only : undefined;
  return {
    name: group.name,
    ...(version === undefined ? {} : { version }),
    nodeCount: group.nodeCount,
  };
}

function repoCounts(graph: Graph): Map<string, number> {
  const counts = new Map<string, number>();
  for (const node of graph.nodes) {
    const repo = node.location?.repo;
    if (repo !== undefined) counts.set(repo, (counts.get(repo) ?? 0) + 1);
  }
  return counts;
}

function stackGroups(graph: Graph): Map<string, StackGroup> {
  const groups = new Map<string, StackGroup>();
  for (const node of graph.nodes) {
    // Una tecnología repetida en el mismo nodo cuenta una vez.
    const seen = new Set<string>();
    for (const tech of node.tech ?? []) {
      const key = tech.name.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { name: tech.name, versions: new Set(), nodeCount: 0 };
        groups.set(key, group);
      }
      group.versions.add(tech.version);
      if (!seen.has(key)) {
        seen.add(key);
        group.nodeCount++;
      }
    }
  }
  return groups;
}

export function buildSidebar(graph: Graph): SidebarData {
  const counts = repoCounts(graph);
  const repos = graph.analysis.sources.map((source) => ({
    name: source.name,
    ...(source.url === undefined ? {} : { url: source.url }),
    ...(source.ref === undefined ? {} : { ref: source.ref }),
    ...(source.commit === undefined ? {} : { commit: source.commit.slice(0, 7) }),
    nodeCount: counts.get(source.name) ?? 0,
  }));
  const all = [...stackGroups(graph).values()].map(toEntry).toSorted(byUse);
  return {
    repos,
    stack: all.slice(0, MAX_STACK),
    stackOmitted: Math.max(0, all.length - MAX_STACK),
  };
}
