/**
 * Traduce una vista ya calculada (posiciones incluidas) a nodos y aristas de React Flow (ADR-022,
 * L7–L8). Es lo único que conoce los dos modelos.
 *
 * Las aristas son rectas entre los bordes de los nodos, como en el mock: con posiciones que no van
 * de izquierda a derecha (las del contrato), las curvas entre asas laterales daban vueltas. Como
 * los nodos no se mueven, la geometría se calcula aquí, sin medir el DOM.
 *
 * Lentes (tarea 5.4, ADR-030, W2): con una lente elegida, las aristas de sus tipos se resaltan y
 * las demás quedan tenues; un nodo sin hallazgos de la lente que no toca ninguna arista resaltada
 * se atenúa.
 */
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";
import { ALL_LENSES, isHotEdge, type LensFilter } from "../graph/lenses.ts";
import type { ViewEdge } from "../graph/views.ts";

/**
 * `selected`: es el nodo del panel de detalle (tarea 4.4). `lens`: la lente elegida; `dimmed`: no
 * tiene datos de ella (tarea 5.4).
 */
export type InfraNodeData = {
  node: PlacedNode;
  enterable: boolean;
  selected: boolean;
  lens: LensFilter;
  dimmed: boolean;
  /** Tareas sin cerrar, suyas o de lo que lleva dentro (ADR-064). */
  tasks: number;
};
export type InfraFlowNode = Node<InfraNodeData, "infra">;

/** Segmento de la arista y dónde va su etiqueta, en píxeles del lienzo. */
export type InfraEdgeData = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
};
export type InfraFlowEdge = Edge<InfraEdgeData, "infra">;

/** Relaciones de código, no de red: línea discontinua (como el mock). */
const DASHED_KINDS: ReadonlySet<string> = new Set(["import", "fk"]);

/** Hueco entre la línea y el borde del nodo, y separación de una pareja ida/vuelta. */
const GAP = 4;
const PAIR_OFFSET = 9;

function toFlowNode(node: PlacedNode, data: InfraNodeData): InfraFlowNode {
  return {
    id: node.id,
    type: "infra",
    position: { x: node.x, y: node.y },
    width: node.width,
    height: node.height,
    data,
    draggable: false,
    connectable: false,
    selectable: false,
    // El foco lo recibe el botón "entrar" del nodo, no el contenedor de React Flow.
    focusable: false,
    // Sin arrastrar ni seleccionar, React Flow quita el ratón al nodo entero, y con él a su botón.
    style: { pointerEvents: "all" },
  };
}

/** Punto donde la recta desde el centro de `box` en la dirección (dx, dy) cruza su borde. */
function clip(box: PlacedNode, cx: number, cy: number, dx: number, dy: number): [number, number] {
  const hw = box.width / 2 + GAP;
  const hh = box.height / 2 + GAP;
  const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return [cx + dx * t, cy + dy * t];
}

/**
 * Geometría de una arista. Si también existe la arista contraria, las dos se separan en paralelo
 * (el perpendicular cambia de signo con el sentido) y cada etiqueta se acerca a su origen.
 */
export function edgeGeometry(
  source: PlacedNode,
  target: PlacedNode,
  paired: boolean,
): InfraEdgeData | undefined {
  const dx = target.x + target.width / 2 - (source.x + source.width / 2);
  const dy = target.y + target.height / 2 - (source.y + source.height / 2);
  const length = Math.hypot(dx, dy);
  if (length === 0) return undefined;
  const offset = paired ? PAIR_OFFSET : 0;
  const nx = (-dy / length) * offset;
  const ny = (dx / length) * offset;
  const [x1, y1] = clip(
    source,
    source.x + source.width / 2 + nx,
    source.y + source.height / 2 + ny,
    dx,
    dy,
  );
  const [x2, y2] = clip(
    target,
    target.x + target.width / 2 + nx,
    target.y + target.height / 2 + ny,
    -dx,
    -dy,
  );
  const at = paired ? 0.35 : 0.5;
  return { x1, y1, x2, y2, labelX: x1 + (x2 - x1) * at, labelY: y1 + (y2 - y1) * at };
}

/** Cómo se ve una arista con la lente elegida: resaltada, tenue o normal (con "Todo"). */
type EdgeEmphasis = "hot" | "faint" | "normal";

function emphasisOf(edge: ViewEdge, lens: LensFilter): EdgeEmphasis {
  if (lens === ALL_LENSES) return "normal";
  return isHotEdge(lens, edge.kind) ? "hot" : "faint";
}

function edgeClass(edge: ViewEdge, emphasis: EdgeEmphasis): string {
  return [
    "im-edge",
    `im-edge-${edge.kind}`,
    DASHED_KINDS.has(edge.kind) ? "im-edge-dashed" : "",
    edge.implicit ? "im-edge-implicit" : "",
    emphasis === "normal" ? "" : `im-edge-${emphasis}`,
  ]
    .filter(Boolean)
    .join(" ");
}

function toFlowEdge(edge: ViewEdge, data: InfraEdgeData, emphasis: EdgeEmphasis): InfraFlowEdge {
  return {
    id: edge.id,
    type: "infra",
    source: edge.from,
    target: edge.to,
    label: edge.label,
    data,
    className: edgeClass(edge, emphasis),
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: emphasis === "hot" ? "var(--accent)" : "var(--line-strong)",
    },
    focusable: false,
    selectable: false,
  };
}

/** Si un nodo se atenúa con la lente: sin hallazgos de ella y sin aristas resaltadas. */
function isDimmed(node: PlacedNode, lens: LensFilter, touched: ReadonlySet<string>): boolean {
  return lens !== ALL_LENSES && node.lenses?.[lens] === undefined && !touched.has(node.id);
}

export function toFlow(
  view: LaidOutView,
  canEnter: (node: PlacedNode) => boolean,
  selectedId?: string,
  lens: LensFilter = ALL_LENSES,
  tasks?: ReadonlyMap<string, number>,
): { nodes: InfraFlowNode[]; edges: InfraFlowEdge[] } {
  // Nodos en un extremo de una arista resaltada: tienen datos de la lente aunque no tengan hallazgos
  // (un `external` al que se llama por HTTPS).
  const touched = new Set<string>();
  for (const edge of view.edges) {
    if (!isHotEdge(lens, edge.kind)) continue;
    touched.add(edge.from);
    touched.add(edge.to);
  }
  const nodes = view.nodes.map((node) =>
    toFlowNode(node, {
      node,
      enterable: !node.ref && canEnter(node),
      selected: node.id === selectedId,
      lens,
      dimmed: isDimmed(node, lens, touched),
      tasks: tasks?.get(node.id) ?? 0,
    }),
  );
  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const keys = new Set(view.edges.map((edge) => `${edge.from}>${edge.to}`));
  const edges: InfraFlowEdge[] = [];
  for (const edge of view.edges) {
    const source = byId.get(edge.from);
    const target = byId.get(edge.to);
    if (!source || !target) continue;
    const data = edgeGeometry(source, target, keys.has(`${edge.to}>${edge.from}`));
    if (data) edges.push(toFlowEdge(edge, data, emphasisOf(edge, lens)));
  }
  return { nodes, edges };
}
