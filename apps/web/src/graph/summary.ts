/**
 * Resumen de un grafo ya validado para la vista provisional de la tarea 4.1 (ADR-021): cuántos
 * nodos hay de cada tipo y la lista de nodos por nivel. En la 4.2 el lienzo sustituye la lista,
 * pero los recuentos siguen sirviendo para la barra lateral (4.5).
 */
import { NODE_KINDS, type Graph, type Node, type NodeKind } from "@infra-map/graph-schema";

/** Nombres visibles de los tipos de nodo. El contrato guarda claves en inglés (ADR-011). */
export const KIND_LABELS: Readonly<Record<NodeKind, string>> = {
  actor: "Actor",
  system: "Sistema",
  frontend: "Frontend",
  backend: "Backend",
  database: "Base de datos",
  cloud: "Nube",
  external: "Externo",
  module: "Módulo",
  file: "Archivo",
  endpoint: "Endpoint",
  table: "Tabla",
};

export interface KindCount {
  kind: NodeKind;
  count: number;
}

export interface LevelGroup {
  level: number;
  nodes: Node[];
}

export interface GraphSummaryData {
  nodeCount: number;
  edgeCount: number;
  findingCount: number;
  /** Solo los tipos presentes, en el orden del contrato. */
  byKind: KindCount[];
  /** Niveles presentes, de menor a mayor; dentro de cada uno, por nombre. */
  levels: LevelGroup[];
}

const byName = new Intl.Collator("es", { sensitivity: "base", numeric: true });

export function summarize(graph: Graph): GraphSummaryData {
  const counts = new Map<NodeKind, number>();
  const levels = new Map<number, Node[]>();
  for (const node of graph.nodes) {
    counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
    const group = levels.get(node.level);
    if (group) group.push(node);
    else levels.set(node.level, [node]);
  }
  return {
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    findingCount: graph.findings.length,
    byKind: NODE_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({
      kind,
      count: counts.get(kind) ?? 0,
    })),
    levels: [...levels.entries()]
      .toSorted(([a], [b]) => a - b)
      .map(([level, nodes]) => ({
        level,
        nodes: nodes.toSorted((a, b) => byName.compare(a.name, b.name) || compareIds(a, b)),
      })),
  };
}

function compareIds(a: Node, b: Node): number {
  if (a.id < b.id) return -1;
  return a.id > b.id ? 1 : 0;
}
