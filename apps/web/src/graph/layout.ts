/**
 * Posiciones de una vista (tarea 4.2, ADR-022, L5–L6). Corre en el Web Worker.
 *
 * - Tamaño fijo por tipo de nodo (como el mock): el layout se calcula antes de pintar y es
 *   determinista.
 * - Si el grafo trae `layout` para la vista y cubre todos sus nodos, se usa (porcentaje del lienzo
 *   pasado a píxeles). Si falta alguno, ELK coloca la vista entera.
 * - ELK (`layered`, de izquierda a derecha) en su versión "bundled": dentro del worker corre en el
 *   mismo hilo, sin crear otro Worker ni pedir nada por red.
 */
import type { Graph } from "@infra-map/graph-schema";
import ELK from "elkjs/lib/elk.bundled.js";
import type { GraphView, ViewNode } from "./views.ts";

export interface Size {
  width: number;
  height: number;
}

export interface PlacedNode extends ViewNode, Size {
  /** Esquina superior izquierda, en píxeles del lienzo. */
  x: number;
  y: number;
}

export interface LaidOutView extends Omit<GraphView, "nodes"> {
  nodes: PlacedNode[];
  /** De dónde salen las posiciones. */
  source: "graph" | "elk";
}

const NODE_SIZE: Size = { width: 178, height: 96 };
const SYSTEM_SIZE: Size = { width: 230, height: 116 };

export function nodeSize(node: Pick<ViewNode, "kind">): Size {
  return node.kind === "system" ? SYSTEM_SIZE : NODE_SIZE;
}

/** Lienzo de referencia para las posiciones en % del contrato (proporción 16:10, como el mock). */
export const CANVAS: Size = { width: 1600, height: 1000 };

const ELK_OPTIONS: Readonly<Record<string, string>> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.spacing.nodeNode": "48",
  "elk.layered.spacing.nodeNodeBetweenLayers": "96",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.padding": "[top=24,left=24,bottom=24,right=24]",
};

const elk = new ELK();

export async function layoutView(view: GraphView, graph: Graph): Promise<LaidOutView> {
  const fixed = fromGraphLayout(view, graph);
  if (fixed) return { ...view, nodes: fixed, source: "graph" };

  const result = await elk.layout({
    id: view.id,
    layoutOptions: ELK_OPTIONS,
    children: view.nodes.map(elkChild),
    edges: view.edges.map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
  });
  const placed = new Map((result.children ?? []).map((child) => [child.id, child]));
  const nodes = view.nodes.map((node) => {
    const child = placed.get(node.id);
    return place(node, child?.x ?? 0, child?.y ?? 0);
  });
  return { ...view, nodes, source: "elk" };
}

/** Posiciones del contrato si cubren toda la vista; las del contrato son el centro del nodo. */
function fromGraphLayout(view: GraphView, graph: Graph): PlacedNode[] | undefined {
  const positions = graph.layout?.[view.id];
  if (!positions) return undefined;
  const nodes: PlacedNode[] = [];
  for (const node of view.nodes) {
    const position = positions[node.id];
    if (!position) return undefined;
    const { width, height } = nodeSize(node);
    const x = (position.x / 100) * CANVAS.width - width / 2;
    nodes.push(place(node, x, (position.y / 100) * CANVAS.height - height / 2));
  }
  return nodes;
}

function elkChild(node: ViewNode): { id: string; width: number; height: number } {
  const { width, height } = nodeSize(node);
  return { id: node.id, width, height };
}

function place(node: ViewNode, x: number, y: number): PlacedNode {
  return { ...node, ...nodeSize(node), x, y };
}
