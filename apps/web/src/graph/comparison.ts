/**
 * Qué cambió entre dos mapas, listo para pintar (ADR-066). Lo calcula el worker: al hilo principal solo llegan
 * nombres y totales, nunca los dos grafos. Las listas se recortan; los totales, no.
 */
import type { Edge, Graph, Node } from "@infra-map/graph-schema";
import {
  compareGraphs,
  countChanges,
  sameAnalyzer,
  type ChangeCounts,
  type NodeChange,
  type ProblemChange,
  type TechChange,
} from "@infra-map/graph-schema/compare";
import type { EdgeKind } from "@infra-map/graph-schema/constants";
import {
  findProblems,
  PROBLEM_LEVELS,
  summarizeProblems,
  type HealthSummary,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { KIND_LABELS } from "./summary.ts";
import { ROOT_VIEW } from "./views.ts";

/** Elementos que se envían de cada lista. */
export const MAX_COMPARED = 100;

export interface ComparedPiece {
  id: string;
  name: string;
  kind: string;
  /** De qué pieza cuelga, si no es de primer nivel. */
  parent: string | undefined;
  /** Vista del mapa en la que sale. */
  viewId: string;
  /** Cuántas piezas lleva dentro que también aparecieron o desaparecieron. */
  inside: number;
  /** Hay otra igual, en nombre y tipo, en la lista contraria: puede ser la misma en otro sitio (H4). */
  maybeMoved: boolean;
}

export interface ChangedPiece {
  id: string;
  name: string;
  viewId: string;
  details: string[];
}

export interface ComparedEdge {
  /** Única en su lista. */
  key: string;
  from: string;
  to: string;
  how: string;
}

export interface ComparedProblem {
  /** Única en su lista. */
  key: string;
  level: ProblemLevel;
  title: string;
  pieceId: string;
  piece: string;
  viewId: string;
  path: string | undefined;
  count: number;
}

/** Una lista recortada. `total` cuenta lo que tendría entera. */
export interface Compared<T> {
  items: T[];
  total: number;
}

export interface ComparisonData {
  before: MapFacts;
  after: MapFacts;
  counts: ChangeCounts;
  /** Cuántas de las que cambiaron solo cambiaron de nombre. */
  renamed: number;
  /** Sin valor si alguno de los dos no dice con qué versión se hizo (H6). */
  sameAnalyzer: boolean | undefined;
  added: Compared<ComparedPiece>;
  removed: Compared<ComparedPiece>;
  changed: Compared<ChangedPiece>;
  newEdges: Compared<ComparedEdge>;
  lostEdges: Compared<ComparedEdge>;
  newProblems: Compared<ComparedProblem>;
  lostProblems: Compared<ComparedProblem>;
}

export interface MapFacts {
  report: HealthSummary;
  /** Se analizó entero: si no, lo que falta puede seguir en el código. */
  complete: boolean;
}

export function buildComparison(before: Graph, after: Graph): ComparisonData {
  const comparison = compareGraphs(before, after);
  const { nodes, edges, problems } = comparison;
  const old = new Map(before.nodes.map((node) => [node.id, node]));
  const current = new Map(after.nodes.map((node) => [node.id, node]));
  const moved = movedKeys(nodes.added, nodes.removed);
  return {
    before: factsOf(before),
    after: factsOf(after),
    counts: countChanges(comparison),
    renamed: nodes.changed.filter(isOnlyRenamed).length,
    sameAnalyzer: sameAnalyzer(before.analysis.generator.version, after.analysis.generator.version),
    added: pieces(nodes.added, current, moved),
    removed: pieces(nodes.removed, old, moved),
    changed: cut(nodes.changed, (change) => toChanged(change, old, current)),
    newEdges: cut(edges.added, (edge) => toEdge(edge, current)),
    lostEdges: cut(edges.removed, (edge) => toEdge(edge, old)),
    newProblems: cut(byLevel(problems.added), (change, i) => toProblem(change, i, current)),
    lostProblems: cut(byLevel(problems.removed), (change, i) => toProblem(change, i, old)),
  };
}

const isOnlyRenamed = ({ renamed, retyped, moved, tech }: NodeChange): boolean =>
  renamed && !retyped && !moved && tech.length === 0;

type Nodes = ReadonlyMap<string, Node>;

function cut<T, U>(list: readonly T[], convert: (item: T, i: number) => U): Compared<U> {
  return { items: list.slice(0, MAX_COMPARED).map(convert), total: list.length };
}

function factsOf({ findings, coverage, analysis }: Graph): MapFacts {
  return {
    report: summarizeProblems(findProblems(findings), coverage, analysis.rules),
    complete: coverage?.complete === true,
  };
}

const viewOf = ({ parentId }: Node): string => parentId ?? ROOT_VIEW;

/** El nombre de quien la contiene; el sistema es el proyecto entero, y no dice nada. */
function parentName({ parentId }: Node, nodes: Nodes): string | undefined {
  const parent = parentId === undefined ? undefined : nodes.get(parentId);
  return parent === undefined || parent.kind === "system" ? undefined : parent.name;
}

const twinKey = ({ kind, name }: Node) => JSON.stringify([kind, name]);

/** Las que salen una sola vez en una lista. */
const onceIn = (nodes: readonly Node[]) => {
  const counts = new Map<string, number>();
  for (const node of nodes) counts.set(twinKey(node), (counts.get(twinKey(node)) ?? 0) + 1);
  return new Set([...counts].filter(([, total]) => total === 1).map(([key]) => key));
};

/** Las que están una sola vez en cada lista con el mismo nombre y tipo. */
function movedKeys(added: readonly Node[], removed: readonly Node[]): ReadonlySet<string> {
  const gone = onceIn(removed);
  return new Set([...onceIn(added)].filter((key) => gone.has(key)));
}

/** Solo las de más arriba: con una aplicación nueva, lo que lleva dentro se cuenta, no se repite. */
function pieces(
  list: readonly Node[],
  nodes: Nodes,
  moved: ReadonlySet<string>,
): Compared<ComparedPiece> {
  const ids = new Set(list.map(({ id }) => id));
  const inside = new Map<string, number>();
  for (const node of list) {
    let top = node;
    let parent = node.parentId === undefined ? undefined : nodes.get(node.parentId);
    // El contrato no admite ciclos, y no hay más de cuatro niveles.
    while (parent !== undefined && ids.has(parent.id)) {
      top = parent;
      parent = parent.parentId === undefined ? undefined : nodes.get(parent.parentId);
    }
    if (top !== node) inside.set(top.id, (inside.get(top.id) ?? 0) + 1);
  }
  const tops = list
    .filter(({ parentId }) => parentId === undefined || !ids.has(parentId))
    .toSorted((a, b) => a.level - b.level || a.name.localeCompare(b.name, "es"));
  return cut(tops, (node) => ({
    id: node.id,
    name: node.name,
    kind: KIND_LABELS[node.kind],
    parent: parentName(node, nodes),
    viewId: viewOf(node),
    inside: inside.get(node.id) ?? 0,
    maybeMoved: moved.has(twinKey(node)),
  }));
}

function toChanged(change: NodeChange, old: Nodes, current: Nodes): ChangedPiece {
  const { before, after, renamed, retyped, moved, tech } = change;
  const home = (node: Node, nodes: Nodes) => parentName(node, nodes) ?? "el primer nivel";
  return {
    id: after.id,
    name: after.name,
    viewId: viewOf(after),
    details: [
      ...(renamed ? [`Antes se llamaba ${before.name}`] : []),
      ...(retyped ? [`Pasa de ${KIND_LABELS[before.kind]} a ${KIND_LABELS[after.kind]}`] : []),
      ...(moved ? [`Antes estaba en ${home(before, old)}; ahora, en ${home(after, current)}`] : []),
      ...tech.map(techText),
    ],
  };
}

function techText({ name, from, to, kind }: TechChange): string {
  if (kind === "added") return `Ahora usa ${name}${to === undefined ? "" : ` ${to}`}`;
  if (kind === "removed") return `Ya no usa ${name}${from === undefined ? "" : ` ${from}`}`;
  return `${name} pasa de ${from ?? "sin versión"} a ${to ?? "sin versión"}`;
}

const EDGE_LABELS: Readonly<Record<EdgeKind, string>> = {
  https: "Por internet (HTTPS)",
  http: "Sin cifrar (HTTP)",
  grpc: "Por gRPC",
  websocket: "En tiempo real (WebSocket)",
  oauth: "Para entrar con una cuenta (OAuth)",
  sql: "Para leer o guardar datos",
  queue: "Por una cola de mensajes",
  webhook: "Con avisos automáticos (webhook)",
  import: "Usa su código",
  fk: "Tablas relacionadas",
  deploy: "Para publicarse",
  depends: "Depende de ella",
};

function toEdge({ from, to, kind }: Edge, nodes: Nodes): ComparedEdge {
  return {
    key: JSON.stringify([from, to, kind]),
    from: nodes.get(from)?.name ?? from,
    to: nodes.get(to)?.name ?? to,
    how: EDGE_LABELS[kind],
  };
}

const byLevel = (changes: readonly ProblemChange[]) =>
  changes.toSorted((a, b) => PROBLEM_LEVELS.indexOf(a.level) - PROBLEM_LEVELS.indexOf(b.level));

function toProblem(
  { finding, level, count }: ProblemChange,
  position: number,
  nodes: Nodes,
): ComparedProblem {
  const { nodeId, ruleId, message, location } = finding;
  const node = nodes.get(nodeId);
  return {
    key: String(position),
    level,
    title: reportCard(ruleId)?.title ?? message,
    pieceId: nodeId,
    piece: node?.name ?? nodeId,
    viewId: node === undefined ? ROOT_VIEW : viewOf(node),
    path: location?.path,
    count,
  };
}
