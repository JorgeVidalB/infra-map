/**
 * Convierte los datos del mock (docs/mock/infra-map-mock.html: estructuras N y V) en el
 * ejemplo examples/nova-store.graph.json con el formato del contrato. Proyecto ficticio.
 *
 * Uso: pnpm --filter @infra-map/graph-schema example
 *
 * Los objetos N y V se evalúan en un contexto vm vacío (sin acceso a globals de Node).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import {
  assertGraph,
  SCHEMA_VERSION,
  type Commit,
  type Edge,
  type EdgeKind,
  type Finding,
  type Graph,
  type Layout,
  type Lens,
  type Node,
  type NodeKind,
  type Severity,
  type Tech,
} from "../src/index.ts";

type MockFinding = [Severity, string];
type MockCommit = [string, string, string];
interface MockNode {
  name: string;
  kind: NodeKind;
  desc?: string;
  tech?: string[];
  repo?: string;
  path?: string;
  changes?: number;
  lens: Partial<Record<string, MockFinding[]>>;
  commits?: MockCommit[];
}
interface MockView {
  nodes: [string, number, number, boolean?][];
  edges: [string, string, EdgeKind, string][];
}

const MOCK = fileURLToPath(new URL("../../../docs/mock/infra-map-mock.html", import.meta.url));
const OUT = fileURLToPath(new URL("../examples/nova-store.graph.json", import.meta.url));
/** Fecha de referencia del mock: las fechas relativas ("hace 2 h") se calculan desde aquí. */
const BASE = new Date("2026-12-02T12:00:00Z");
const LENS_MAP: Record<string, Lens> = {
  seguridad: "security",
  comunicacion: "communication",
  datos: "data",
  despliegue: "deployment",
};

function extract(source: string, name: string): unknown {
  const match = new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\});`).exec(source);
  if (!match?.[1]) throw new Error(`No se encontró "const ${name}" en el mock`);
  return runInNewContext(`(${match[1]})`, Object.create(null), { timeout: 1000 });
}

function parseTech(value: string): Tech {
  const match = /^(.*?)\s+v?(\d[\w.+-]*)$/.exec(value);
  return match?.[1] && match[2] ? { name: match[1], version: match[2] } : { name: value };
}

/** "hace 2 h · nova-infra" → fecha ISO + repo opcional. */
function parseWhen(value: string): { date: string; repo?: string } {
  const [when = "", repo] = value.split(" · ");
  const hours = /hace (\d+) h/.exec(when);
  const days = /hace (\d+) días/.exec(when);
  const offsetHours = hours
    ? Number(hours[1])
    : days
      ? Number(days[1]) * 24
      : when === "ayer"
        ? 24
        : 0;
  const date = new Date(BASE.getTime() - offsetHours * 3_600_000).toISOString();
  return repo ? { date, repo } : { date };
}

const html = readFileSync(MOCK, "utf8");
const N = extract(html, "N") as Record<string, MockNode>;
const V = extract(html, "V") as Record<string, MockView>;

// Jerarquía: en cada vista, los nodos que no son "ref" son hijos del nodo de esa vista.
const parentOf = new Map<string, string | undefined>();
for (const [viewId, view] of Object.entries(V)) {
  for (const [id, , , isRef] of view.nodes) {
    if (!isRef) parentOf.set(id, viewId === "_top" ? undefined : viewId);
  }
}
const levelOf = (id: string): number => {
  const parent = parentOf.get(id);
  return parent === undefined ? 1 : levelOf(parent) + 1;
};
const repoOf = (id: string): string | undefined => {
  const node = N[id];
  if (node?.repo) return node.repo;
  const parent = parentOf.get(id);
  return parent ? repoOf(parent) : undefined;
};

const nodes: Node[] = [];
const findings: Finding[] = [];
for (const [id, m] of Object.entries(N)) {
  if (!parentOf.has(id)) throw new Error(`Nodo ${id} no aparece en ninguna vista`);
  const parentId = parentOf.get(id);
  const node: Node = { id, level: levelOf(id), kind: m.kind, name: m.name };
  if (parentId) node.parentId = parentId;
  if (m.desc) node.description = m.desc;
  // El nodo "system" del mock lista resúmenes ("3 repos"), no tecnologías: la web los calcula.
  if (m.tech?.length && m.kind !== "system") node.tech = m.tech.map(parseTech);
  if (m.repo && m.path) {
    // En el mock, los archivos de auth tienen rutas relativas a apps/store/src.
    const path =
      m.kind === "file" && !m.path.startsWith("apps/") ? `apps/store/src/${m.path}` : m.path;
    node.location = { repo: m.repo, path };
  } else if (m.kind === "endpoint" && m.path) {
    node.url = `https://${m.path}`;
  }
  // El nodo "system" del mock resume hallazgos y commits de sus hijos; en el contrato ese
  // resumen lo calcula la web agregando descendientes (ADR-011), así que no se copia.
  const isSummary = m.kind === "system";
  if (!isSummary && (m.changes !== undefined || m.commits?.length)) {
    const commits: Commit[] = (m.commits ?? []).map(([sha, message, when]) => {
      const { date, repo } = parseWhen(when);
      const commitRepo = repo ?? repoOf(id);
      return commitRepo ? { sha, message, date, repo: commitRepo } : { sha, message, date };
    });
    node.activity = { windowDays: 7, changes: m.changes ?? commits.length, commits };
  }
  nodes.push(node);

  for (const [mockLens, items] of Object.entries(isSummary ? {} : m.lens)) {
    const lens = LENS_MAP[mockLens];
    if (!lens) throw new Error(`Lente desconocida en ${id}: ${mockLens}`);
    for (const [severity, message] of items ?? [])
      findings.push({ nodeId: id, lens, severity, message });
  }
}

// Aristas de todas las vistas, sin duplicados.
const edges: Edge[] = [];
const seen = new Set<string>();
for (const view of Object.values(V)) {
  for (const [from, to, kind, label] of view.edges) {
    const key = `${from}>${to}>${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push(label ? { from, to, kind, label } : { from, to, kind });
  }
}

// Posiciones del mock (en %), incluidas las de los nodos "ref".
const layout: Layout = {};
for (const [viewId, view] of Object.entries(V)) {
  layout[viewId === "_top" ? "root" : viewId] = Object.fromEntries(
    view.nodes.map(([id, x, y]) => [id, { x, y }]),
  );
}

const graph: Graph = {
  $schema: "../graph.schema.json",
  schemaVersion: SCHEMA_VERSION,
  analysis: {
    generatedAt: BASE.toISOString(),
    generator: { name: "infra-map-mock", version: "0.0.0" },
    sources: [
      { name: "nova-web", ref: "main", commit: "a1c9f3e" },
      { name: "nova-api", ref: "main", commit: "7be20d1" },
      { name: "nova-infra", ref: "main", commit: "03fd9c2" },
    ],
  },
  project: { id: "nova-store", name: "Nova Store", description: N["nova"]?.desc ?? "Nova Store" },
  nodes,
  edges,
  findings,
  layout,
};

assertGraph(graph);
writeFileSync(OUT, `${JSON.stringify(graph, null, 2)}\n`);
console.log(
  `Escrito ${OUT}: ${nodes.length} nodos, ${edges.length} aristas, ${findings.length} hallazgos`,
);
