/**
 * Resumen de un grafo ya validado (ADR-021): recuentos y nodos por tipo. Lo calcula el Web Worker
 * y se envía al hilo principal sin los nodos (ADR-022, L3); lo usa la barra de la vista y lo usará
 * la barra lateral (4.5).
 */
import type { Graph } from "@infra-map/graph-schema";
import { NODE_KINDS, type Lens, type NodeKind } from "@infra-map/graph-schema/constants";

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

/** Nombres visibles de las lentes (tarea 4.4: los hallazgos se agrupan por lente). */
export const LENS_LABELS: Readonly<Record<Lens, string>> = {
  security: "Seguridad",
  communication: "Comunicación",
  data: "Datos",
  deployment: "Despliegue",
};

export interface KindCount {
  kind: NodeKind;
  count: number;
}

export interface GraphSummaryData {
  nodeCount: number;
  edgeCount: number;
  findingCount: number;
  /** Solo los tipos presentes, en el orden del contrato. */
  byKind: KindCount[];
}

export function summarize(graph: Graph): GraphSummaryData {
  const counts = new Map<NodeKind, number>();
  for (const node of graph.nodes) counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1);
  return {
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    findingCount: graph.findings.length,
    byKind: NODE_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({
      kind,
      count: counts.get(kind) ?? 0,
    })),
  };
}
