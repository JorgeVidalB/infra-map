/**
 * Compara dos mapas de un proyecto (ADR-066): qué piezas, conexiones y problemas aparecieron, cambiaron o
 * desaparecieron. Lo comparten la API, que guarda las cuentas de cada mapa, y el worker de la web.
 *
 * Las piezas se emparejan por su id, que sale del tipo y la ruta (ADR-012). No cuentan la línea, la actividad ni la
 * descripción: cambian sin que cambie el mapa.
 */
import { findProblems, type ProblemLevel } from "./problems.ts";
import type { Edge, Finding, Graph, Node } from "./schema.ts";

export interface TechChange {
  readonly name: string;
  /** Sin versión si no se conoce. `undefined` en los dos lados no llega aquí. */
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly kind: "added" | "removed" | "version";
}

export interface NodeChange {
  readonly before: Node;
  readonly after: Node;
  readonly renamed: boolean;
  readonly retyped: boolean;
  /** Cuelga de otra pieza. */
  readonly moved: boolean;
  readonly tech: readonly TechChange[];
}

/** Los avisos de una regla en una pieza y un archivo que hay de más en uno de los dos mapas. */
export interface ProblemChange {
  readonly finding: Finding;
  readonly level: ProblemLevel;
  readonly count: number;
}

export interface GraphComparison {
  readonly nodes: {
    readonly added: readonly Node[];
    readonly removed: readonly Node[];
    readonly changed: readonly NodeChange[];
  };
  readonly edges: { readonly added: readonly Edge[]; readonly removed: readonly Edge[] };
  readonly problems: {
    readonly added: readonly ProblemChange[];
    readonly removed: readonly ProblemChange[];
  };
}

/** Las cuentas de una comparación: lo que se guarda con cada mapa. */
export interface ChangeCounts {
  readonly nodesAdded: number;
  readonly nodesRemoved: number;
  readonly nodesChanged: number;
  readonly edgesAdded: number;
  readonly edgesRemoved: number;
  readonly problemsAdded: number;
  readonly problemsRemoved: number;
}

type Comparable = Pick<Graph, "nodes" | "edges" | "findings">;

export function compareGraphs(before: Comparable, after: Comparable): GraphComparison {
  const problemsBefore = problemsOf(before.findings);
  const problemsAfter = problemsOf(after.findings);
  const edgesBefore = new Map(before.edges.map((edge) => [edgeKey(edge), edge]));
  const edgesAfter = new Map(after.edges.map((edge) => [edgeKey(edge), edge]));
  return {
    nodes: compareNodes(before.nodes, after.nodes),
    edges: { added: missing(edgesAfter, edgesBefore), removed: missing(edgesBefore, edgesAfter) },
    problems: {
      added: moreIn(problemsAfter, problemsBefore),
      removed: moreIn(problemsBefore, problemsAfter),
    },
  };
}

export function countChanges({ nodes, edges, problems }: GraphComparison): ChangeCounts {
  return {
    nodesAdded: nodes.added.length,
    nodesRemoved: nodes.removed.length,
    nodesChanged: nodes.changed.length,
    edgesAdded: edges.added.length,
    edgesRemoved: edges.removed.length,
    problemsAdded: total(problems.added),
    problemsRemoved: total(problems.removed),
  };
}

/**
 * Si dos mapas se hicieron con las mismas reglas del analizador. Sin su huella (`+…`), un mapa de antes no lo dice.
 */
export function sameAnalyzer(a: string | undefined, b: string | undefined): boolean | undefined {
  if (!a?.includes("+") || !b?.includes("+")) return undefined;
  return a === b;
}

const total = (changes: readonly ProblemChange[]) =>
  changes.reduce((sum, { count }) => sum + count, 0);

function missing<T>(from: ReadonlyMap<string, T>, other: ReadonlyMap<string, T>): T[] {
  return [...from].filter(([key]) => !other.has(key)).map(([, value]) => value);
}

const edgeKey = ({ from, to, kind }: Edge) => JSON.stringify([from, to, kind]);

function compareNodes(before: readonly Node[], after: readonly Node[]): GraphComparison["nodes"] {
  const old = new Map(before.map((node) => [node.id, node]));
  const current = new Map(after.map((node) => [node.id, node]));
  const changed: NodeChange[] = [];
  for (const node of after) {
    const previous = old.get(node.id);
    const change = previous && compareNode(previous, node);
    if (change) changed.push(change);
  }
  return { added: missing(current, old), removed: missing(old, current), changed };
}

function compareNode(before: Node, after: Node): NodeChange | undefined {
  const change = {
    before,
    after,
    renamed: before.name !== after.name,
    retyped: before.kind !== after.kind,
    moved: before.parentId !== after.parentId,
    tech: compareTech(before.tech, after.tech),
  };
  return change.renamed || change.retyped || change.moved || change.tech.length > 0
    ? change
    : undefined;
}

function compareTech(before: Node["tech"] = [], after: Node["tech"] = []): TechChange[] {
  const old = new Map(before.map(({ name, version }) => [name, version]));
  const current = new Map(after.map(({ name, version }) => [name, version]));
  const names = [...new Set([...old.keys(), ...current.keys()])];
  return names.flatMap((name): TechChange[] => {
    const from = old.get(name);
    const to = current.get(name);
    if (!old.has(name)) return [{ name, to, kind: "added" }];
    if (!current.has(name)) return [{ name, from, kind: "removed" }];
    return from === to ? [] : [{ name, from, to, kind: "version" }];
  });
}

/**
 * Los avisos que forman un problema, por regla, pieza y archivo. La línea no cuenta. El mensaje, solo si no hay
 * regla: puede llevar cuentas que cambian solas.
 */
function problemsOf(findings: readonly Finding[]): Map<string, ProblemChange> {
  const found = new Map<string, ProblemChange>();
  for (const { level, findings: places } of findProblems(findings)) {
    for (const finding of places) {
      const { lens, ruleId, nodeId, location, message } = finding;
      const key = JSON.stringify([
        lens,
        ruleId ?? null,
        ruleId === undefined ? message : null,
        nodeId,
        location?.repo ?? null,
        location?.path ?? null,
      ]);
      const count = (found.get(key)?.count ?? 0) + 1;
      found.set(key, { finding, level, count });
    }
  }
  return found;
}

function moreIn(
  from: ReadonlyMap<string, ProblemChange>,
  other: ReadonlyMap<string, ProblemChange>,
): ProblemChange[] {
  return [...from].flatMap(([key, change]) => {
    const count = change.count - (other.get(key)?.count ?? 0);
    return count > 0 ? [{ finding: change.finding, level: change.level, count }] : [];
  });
}
