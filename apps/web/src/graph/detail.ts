/**
 * Ficha de un nodo para el panel de detalle (tarea 4.4, ADR-024, D3). La calcula el Web Worker,
 * dueño del grafo (ADR-022, L3): al hilo principal solo llega la ficha del nodo que se mira.
 *
 * - Hallazgos del propio nodo, del más grave al más leve y por lente, como mucho
 *   `MAX_DETAIL_FINDINGS`; el resto, como recuento. Los de sus descendientes, solo como recuento
 *   (ya cuentan en el estado).
 * - Con una lente elegida (tarea 5.4, ADR-030, W5), solo los hallazgos de esa lente, también en
 *   los recuentos y en el estado (W4). Se filtra antes de recortar: así no se pierde ninguno por los de otras lentes.
 * - La URL del repo de la ubicación sale de `analysis.sources`. Los enlaces se vuelven a comprobar
 *   con `safeUrl` al pintarlos (ADR-009).
 *
 * Es lógica pura: se prueba en Node.
 */
import type { Activity, Finding, Lens, NodeKind, Severity, Tech } from "@infra-map/graph-schema";
import { LENSES } from "@infra-map/graph-schema/constants";
import { gapsOf, type ViewGap } from "./coverage.ts";
import type { GraphIndex } from "./views.ts";

/** Hallazgos que se envían por nodo; con miles, el panel no los lista todos. */
export const MAX_DETAIL_FINDINGS = 200;

export interface DetailLocation {
  repo: string;
  path: string;
  line?: number;
  /** URL del repo, si `analysis.sources` la trae. */
  repoUrl?: string;
}

export type DetailFinding = Omit<Finding, "nodeId"> & {
  /** Posición entre los hallazgos del nodo, en el orden del grafo: identifica el hallazgo. */
  order: number;
};

export interface NodeDetail {
  id: string;
  name: string;
  kind: NodeKind;
  level: number;
  description?: string;
  tech: Tech[];
  location?: DetailLocation;
  url?: string;
  activity?: Activity;
  /**
   * Peor severidad del nodo y sus descendientes (con una lente, solo de sus hallazgos); ausente si
   * no tiene hallazgos.
   */
  status?: Severity;
  hasChildren: boolean;
  /** Hallazgos propios, ordenados y como mucho `MAX_DETAIL_FINDINGS`. */
  findings: DetailFinding[];
  /** Total de hallazgos propios (puede ser mayor que `findings.length`). */
  findingCount: number;
  /** Hallazgos de sus descendientes. */
  innerFindingCount: number;
  /** Partes de este nodo que no se entendieron (tarea 6A.1, ADR-038). */
  gaps: ViewGap[];
}

const SEVERITY_ORDER: Readonly<Record<Severity, number>> = {
  error: 0,
  warn: 1,
  ok: 2,
  info: 3,
};
const LENS_ORDER = new Map<Lens, number>(LENSES.map((lens, i) => [lens, i]));

function compareFindings(a: DetailFinding, b: DetailFinding): number {
  return (
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    (LENS_ORDER.get(a.lens) ?? 0) - (LENS_ORDER.get(b.lens) ?? 0)
  );
}

function toDetailFinding(
  { lens, severity, message, ruleId, location }: Finding,
  order: number,
): DetailFinding {
  return {
    order,
    lens,
    severity,
    message,
    ...(ruleId === undefined ? {} : { ruleId }),
    ...(location === undefined ? {} : { location }),
  };
}

function inLens(lens: Lens | undefined) {
  return (finding: Pick<Finding, "lens">) => lens === undefined || finding.lens === lens;
}

/** Hallazgos de todos los descendientes (la profundidad es como mucho 4: el recorrido termina). */
function countInner(index: GraphIndex, id: string, lens: Lens | undefined): number {
  const matches = inLens(lens);
  let count = 0;
  const pending = [id];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    // Un bucle y no `push(...hijos)`: con miles de hijos, el spread desborda la pila.
    for (const child of index.children.get(current) ?? []) {
      count += index.findings.get(child.id)?.filter(matches).length ?? 0;
      pending.push(child.id);
    }
  }
  return count;
}

/** Ficha de un nodo, o `undefined` si no existe. Con `lens`, solo los hallazgos de esa lente. */
export function buildDetail(
  index: GraphIndex,
  nodeId: string,
  lens?: Lens,
): NodeDetail | undefined {
  const node = index.byId.get(nodeId);
  if (!node) return undefined;
  // `order` se numera antes de filtrar: sigue siendo la posición en el grafo.
  const own = (index.findings.get(node.id) ?? []).map(toDetailFinding).filter(inLens(lens));
  const status =
    lens === undefined ? index.status.get(node.id) : index.lenses.get(node.id)?.[lens]?.worst;
  const repoUrl = node.location
    ? index.graph.analysis.sources.find((source) => source.name === node.location?.repo)?.url
    : undefined;
  return {
    id: node.id,
    name: node.name,
    kind: node.kind,
    level: node.level,
    tech: node.tech ?? [],
    hasChildren: index.children.has(node.id),
    findings: own.toSorted(compareFindings).slice(0, MAX_DETAIL_FINDINGS),
    findingCount: own.length,
    innerFindingCount: countInner(index, node.id, lens),
    gaps: gapsOf(index.graph, node.id),
    ...(node.description === undefined ? {} : { description: node.description }),
    ...(node.location === undefined
      ? {}
      : { location: { ...node.location, ...(repoUrl === undefined ? {} : { repoUrl }) } }),
    ...(node.url === undefined ? {} : { url: node.url }),
    ...(node.activity === undefined ? {} : { activity: node.activity }),
    ...(status === undefined ? {} : { status }),
  };
}
