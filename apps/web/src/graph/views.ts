/**
 * Vistas del grafo (tarea 4.2, ADR-022, L2): qué se dibuja al mirar "por dentro" un nodo, según
 * las reglas de docs/contrato-graph.md:
 *
 * - **Vista de un nodo** = sus hijos directos; la vista `root` = los nodos de nivel 1.
 * - **Aristas implícitas:** una arista entre nodos profundos se muestra uniendo los ancestros
 *   visibles. Si ya hay una explícita entre esos dos nodos, no se duplica.
 * - **Nodos "ref":** si una arista sale de la vista hacia otra rama, se dibuja el nodo de esa rama
 *   que cuelga del mismo ancestro que la vista (punteado, sin poder entrar).
 * - **Estado** = peor severidad de los hallazgos del nodo y de sus descendientes.
 * - **Ruta** (`trail`, tarea 4.3, ADR-023): las vistas desde la raíz hasta esta, para el breadcrumb.
 * - **Resumen por lente** (`lenses`, tarea 5.4, ADR-030, W1): lo mismo que el estado, por lente y
 *   con el número de alertas. El hilo principal elige la lente sin pedir la vista otra vez.
 *
 * Es lógica pura, sin React ni React Flow: corre en el Web Worker y se prueba en Node.
 */
import type { EdgeKind, Finding, Graph, Node, NodeKind, Severity } from "@infra-map/graph-schema";
import { ROOT_VIEW_ID, type Lens } from "@infra-map/graph-schema/constants";
import { isAlert, worseSeverity, type LensStat, type LensStats } from "./lenses.ts";
import { leadTech } from "./lead-tech.ts";

/** Id de la vista de nivel 1 (la misma clave que usa `layout`; reservado en el contrato). */
export const ROOT_VIEW = ROOT_VIEW_ID;

export interface ViewNode {
  id: string;
  name: string;
  kind: NodeKind;
  level: number;
  /** Peor severidad del nodo y sus descendientes; ausente si no tiene hallazgos. */
  status?: Severity;
  /** Resumen de cada lente con hallazgos en el nodo o sus descendientes; ausente si no hay. */
  lenses?: LensStats;
  /** Línea secundaria: actividad reciente o la primera tecnología. */
  meta?: string;
  /** Nodo de otra rama, dibujado como referencia. */
  ref: boolean;
  /** Tiene hijos: hay una vista por dentro. */
  hasChildren: boolean;
}

export interface ViewEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
  /** Proyectada desde nodos más profundos (no está así en el grafo). */
  implicit: boolean;
}

/** Una miga del breadcrumb: una vista de la ruta. */
export interface ViewCrumb {
  /** `root` o el id del nodo. */
  id: string;
  /** Nombre del nodo; en `root`, el del proyecto. */
  name: string;
}

export interface GraphView {
  /** `root` o el id del nodo que se mira por dentro. */
  id: string;
  /** Nombre del nodo que se mira por dentro; ausente en `root`. */
  title?: string;
  /** Vista a la que se sube; ausente en `root`. */
  parentView?: string;
  /** Ruta desde `root` (primera) hasta esta vista (última). */
  trail: ViewCrumb[];
  nodes: ViewNode[];
  edges: ViewEdge[];
}

/** Índice del grafo para calcular vistas sin recorrerlo entero cada vez. */
export interface GraphIndex {
  graph: Graph;
  byId: ReadonlyMap<string, Node>;
  children: ReadonlyMap<string | undefined, readonly Node[]>;
  status: ReadonlyMap<string, Severity>;
  /** Resumen por lente de cada nodo con hallazgos, contando sus descendientes (tarea 5.4). */
  lenses: ReadonlyMap<string, LensStats>;
  /** Hallazgos de cada nodo (solo los suyos), en el orden del grafo (tarea 4.4). */
  findings: ReadonlyMap<string, readonly Finding[]>;
}

/** Suma un hallazgo al resumen de su lente en un nodo. */
function addToLens(stats: Map<string, LensStats>, nodeId: string, lens: Lens, severity: Severity) {
  let own = stats.get(nodeId);
  if (!own) {
    own = {};
    stats.set(nodeId, own);
  }
  const previous: LensStat | undefined = own[lens];
  own[lens] = {
    worst: worseSeverity(previous?.worst, severity),
    alerts: (previous?.alerts ?? 0) + (isAlert(severity) ? 1 : 0),
  };
}

export function indexGraph(graph: Graph): GraphIndex {
  const byId = new Map<string, Node>();
  const children = new Map<string | undefined, Node[]>();
  for (const node of graph.nodes) {
    byId.set(node.id, node);
    const siblings = children.get(node.parentId);
    if (siblings) siblings.push(node);
    else children.set(node.parentId, [node]);
  }

  // Estado: cada hallazgo empeora su nodo y todos sus ancestros. La validación garantiza que no hay
  // ciclos y que la profundidad es como mucho 4, así que el bucle termina.
  const status = new Map<string, Severity>();
  const lenses = new Map<string, LensStats>();
  const findings = new Map<string, Finding[]>();
  for (const finding of graph.findings) {
    const own = findings.get(finding.nodeId);
    if (own) own.push(finding);
    else findings.set(finding.nodeId, [finding]);
    let current = byId.get(finding.nodeId);
    while (current) {
      status.set(current.id, worseSeverity(status.get(current.id), finding.severity));
      addToLens(lenses, current.id, finding.lens, finding.severity);
      current = current.parentId === undefined ? undefined : byId.get(current.parentId);
    }
  }
  return { graph, byId, children, status, lenses, findings };
}

/** Ancestros de un nodo, incluido él mismo, del más profundo al de nivel 1. */
function lineage(index: GraphIndex, id: string): Node[] {
  const chain: Node[] = [];
  let current = index.byId.get(id);
  while (current) {
    chain.push(current);
    current = current.parentId === undefined ? undefined : index.byId.get(current.parentId);
  }
  return chain;
}

function metaOf(node: Node): string | undefined {
  if (node.activity) return `${node.activity.changes} cambios · ${node.activity.windowDays} d`;
  const tech = leadTech(node);
  if (tech) return tech.version ? `${tech.name} ${tech.version}` : tech.name;
  return undefined;
}

function toViewNode(index: GraphIndex, node: Node, ref: boolean): ViewNode {
  const status = index.status.get(node.id);
  const lenses = index.lenses.get(node.id);
  const meta = metaOf(node);
  return {
    id: node.id,
    name: node.name,
    kind: node.kind,
    level: node.level,
    ref,
    hasChildren: index.children.has(node.id),
    ...(status === undefined ? {} : { status }),
    ...(lenses === undefined ? {} : { lenses: { ...lenses } }),
    ...(meta === undefined ? {} : { meta }),
  };
}

function toCrumb(node: Node): ViewCrumb {
  return { id: node.id, name: node.name };
}

/**
 * Calcula una vista. Devuelve `undefined` si la vista no existe (id desconocido) o si el nodo no
 * tiene hijos.
 */
export function buildView(index: GraphIndex, viewId: string): GraphView | undefined {
  const isRoot = viewId === ROOT_VIEW;
  const owner = isRoot ? undefined : index.byId.get(viewId);
  if (!isRoot && !owner) return undefined;
  const members = index.children.get(owner?.id) ?? [];
  if (members.length === 0) return undefined;

  const memberIds = new Set(members.map((node) => node.id));
  // La vista y sus ancestros: una arista hacia ellos no se dibuja (es "hacia afuera" del todo).
  const ancestors = new Set(owner ? lineage(index, owner.id).map((node) => node.id) : []);

  /** Nodo visible que representa a `id` en esta vista, o `undefined` si no se dibuja. */
  const represent = (id: string): { node: Node; ref: boolean } | undefined => {
    if (ancestors.has(id)) return undefined;
    const chain = lineage(index, id);
    const member = chain.find((node) => memberIds.has(node.id));
    if (member) return { node: member, ref: false };
    // Otra rama: el ancestro que cuelga de la vista o de uno de sus ancestros (o de la raíz).
    const branch = chain.find(
      (node) => node.parentId === undefined || ancestors.has(node.parentId),
    );
    return branch ? { node: branch, ref: true } : undefined;
  };

  const refs = new Map<string, Node>();
  const edges = new Map<string, ViewEdge>();
  for (const edge of index.graph.edges) {
    const from = represent(edge.from);
    const to = represent(edge.to);
    if (!from || !to || from.node.id === to.node.id) continue;
    // Entre dos refs no se dibuja: no toca a nada de la vista.
    if (from.ref && to.ref) continue;
    if (from.ref) refs.set(from.node.id, from.node);
    if (to.ref) refs.set(to.node.id, to.node);

    // `>` no es válido en un id del contrato (ID_PATTERN): la clave es inequívoca.
    const key = `${from.node.id}>${to.node.id}`;
    const implicit = from.node.id !== edge.from || to.node.id !== edge.to;
    const existing = edges.get(key);
    // Una explícita gana a las implícitas; entre implícitas, se queda la primera.
    if (existing && (existing.implicit === false || implicit)) continue;
    edges.set(key, {
      id: key,
      from: from.node.id,
      to: to.node.id,
      kind: edge.kind,
      implicit,
      ...(edge.label === undefined ? {} : { label: edge.label }),
    });
  }

  const root: ViewCrumb = { id: ROOT_VIEW, name: index.graph.project.name };
  const path = owner ? lineage(index, owner.id).toReversed() : [];
  return {
    id: isRoot ? ROOT_VIEW : viewId,
    ...(owner ? { title: owner.name, parentView: owner.parentId ?? ROOT_VIEW } : {}),
    trail: [root, ...path.map(toCrumb)],
    nodes: [
      ...members.map((node) => toViewNode(index, node, false)),
      ...[...refs.values()].map((node) => toViewNode(index, node, true)),
    ],
    edges: [...edges.values()],
  };
}
