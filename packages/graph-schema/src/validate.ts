/**
 * Validación de `graph.json` en dos pasos:
 * 1. Estructural: JSON Schema (TypeBox `Value`, interpretado: no usa `eval`, compatible con la CSP de la web).
 * 2. Semántica: reglas que JSON Schema no expresa (ids únicos, referencias, niveles, ciclos).
 */
import { Value } from "typebox/value";
import { MAX_LEVEL, ROOT_VIEW_ID, SCHEMA_VERSION } from "./constants.ts";
import { Graph } from "./schema.ts";

export interface ValidationIssue {
  /** JSON Pointer al valor con problema (ej. `/nodes/3/parentId`). */
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; graph: Graph; warnings: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[]; warnings: ValidationIssue[] };

/** Máximo de errores devueltos, para no inundar la salida con un archivo muy roto. */
const MAX_ISSUES = 100;

export function validateGraph(input: unknown): ValidationResult {
  if (!Value.Check(Graph, input)) {
    const errors = Value.Errors(Graph, input)
      .slice(0, MAX_ISSUES)
      .map((e) => ({ path: e.instancePath || "/", message: e.message }));
    return { ok: false, errors, warnings: [] };
  }
  const graph = input;
  const version = checkVersion(graph.schemaVersion);
  const errors = [...version.errors, ...checkSemantics(graph)].slice(0, MAX_ISSUES);
  const warnings = version.warnings;
  return errors.length > 0 ? { ok: false, errors, warnings } : { ok: true, graph, warnings };
}

/** Valida y lanza un error con todos los problemas. Útil en scripts y tests. */
export function assertGraph(input: unknown): Graph {
  const result = validateGraph(input);
  if (!result.ok) {
    const detail = result.errors.map((e) => `  ${e.path}: ${e.message}`).join("\n");
    throw new Error(`graph.json inválido:\n${detail}`);
  }
  return result.graph;
}

function checkVersion(version: string): { errors: ValidationIssue[]; warnings: ValidationIssue[] } {
  const [major, minor] = version.split(".").map(Number);
  const [knownMajor, knownMinor] = SCHEMA_VERSION.split(".").map(Number);
  const path = "/schemaVersion";
  if (major !== knownMajor) {
    // Versión mayor distinta = incompatible: hay que migrar el archivo o actualizar el consumidor.
    const message = `versión ${version} incompatible con la soportada (${SCHEMA_VERSION})`;
    return { errors: [{ path, message }], warnings: [] };
  }
  if ((minor ?? 0) > (knownMinor ?? 0)) {
    const message = `versión ${version} más nueva que la soportada (${SCHEMA_VERSION}); puede haber datos que no se muestren`;
    return { errors: [], warnings: [{ path, message }] };
  }
  return { errors: [], warnings: [] };
}

function checkSemantics(graph: Graph): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  // Fuentes únicas
  const repos = new Set<string>();
  graph.analysis.sources.forEach((s, i) => {
    if (repos.has(s.name)) add(`/analysis/sources/${i}/name`, `repositorio duplicado: ${s.name}`);
    repos.add(s.name);
  });

  // Nodos únicos
  const nodes = new Map<string, Graph["nodes"][number]>();
  graph.nodes.forEach((n, i) => {
    if (nodes.has(n.id)) add(`/nodes/${i}/id`, `id de nodo duplicado: ${n.id}`);
    if (n.id === ROOT_VIEW_ID) add(`/nodes/${i}/id`, `id reservado para la vista raíz: ${n.id}`);
    nodes.set(n.id, n);
  });

  // Jerarquía y niveles
  graph.nodes.forEach((n, i) => {
    if (n.location && !repos.has(n.location.repo)) {
      add(
        `/nodes/${i}/location/repo`,
        `repositorio no declarado en analysis.sources: ${n.location.repo}`,
      );
    }
    if (n.parentId === undefined) {
      if (n.level !== 1)
        add(`/nodes/${i}/level`, `un nodo sin parentId debe ser nivel 1 (es ${n.level})`);
      return;
    }
    const parent = nodes.get(n.parentId);
    if (!parent) {
      add(`/nodes/${i}/parentId`, `nodo padre inexistente: ${n.parentId}`);
      return;
    }
    if (n.level !== parent.level + 1) {
      add(
        `/nodes/${i}/level`,
        `el nivel debe ser el del padre + 1 (${parent.id} es ${parent.level}, este es ${n.level})`,
      );
    }
  });

  // Ciclos en la jerarquía (A dentro de B dentro de A)
  graph.nodes.forEach((n, i) => {
    const seen = new Set<string>([n.id]);
    let current = n.parentId;
    for (let depth = 0; current !== undefined && depth <= MAX_LEVEL; depth++) {
      if (seen.has(current)) {
        add(`/nodes/${i}/parentId`, `ciclo en la jerarquía en ${n.id}`);
        return;
      }
      seen.add(current);
      current = nodes.get(current)?.parentId;
    }
  });

  // Aristas
  graph.edges.forEach((e, i) => {
    if (!nodes.has(e.from)) add(`/edges/${i}/from`, `nodo inexistente: ${e.from}`);
    if (!nodes.has(e.to)) add(`/edges/${i}/to`, `nodo inexistente: ${e.to}`);
    if (e.from === e.to)
      add(`/edges/${i}`, `una arista no puede unir un nodo consigo mismo: ${e.from}`);
  });

  // Hallazgos
  graph.findings.forEach((f, i) => {
    if (!nodes.has(f.nodeId)) add(`/findings/${i}/nodeId`, `nodo inexistente: ${f.nodeId}`);
    if (f.location && !repos.has(f.location.repo)) {
      add(
        `/findings/${i}/location/repo`,
        `repositorio no declarado en analysis.sources: ${f.location.repo}`,
      );
    }
  });

  // Cobertura (0.5.0): repos declarados, contenedores existentes y lenguajes sin repetir
  const languages = new Set<string>();
  graph.coverage?.languages.forEach((l, i) => {
    if (languages.has(l.name))
      add(`/coverage/languages/${i}/name`, `lenguaje duplicado: ${l.name}`);
    languages.add(l.name);
  });
  graph.coverage?.gaps.forEach((g, i) => {
    if (!repos.has(g.repo)) {
      add(`/coverage/gaps/${i}/repo`, `repositorio no declarado en analysis.sources: ${g.repo}`);
    }
    if (g.nodeId !== undefined && !nodes.has(g.nodeId)) {
      add(`/coverage/gaps/${i}/nodeId`, `nodo inexistente: ${g.nodeId}`);
    }
  });

  // Layout: vistas y nodos deben existir
  for (const [view, positions] of Object.entries(graph.layout ?? {})) {
    if (view !== ROOT_VIEW_ID && !nodes.has(view))
      add(`/layout/${view}`, `vista de un nodo inexistente: ${view}`);
    for (const id of Object.keys(positions)) {
      if (!nodes.has(id)) add(`/layout/${view}/${id}`, `posición de un nodo inexistente: ${id}`);
    }
  }

  return issues;
}

/** Tamaño máximo por defecto de un graph.json en texto (ADR-009: entrada no confiable). */
export const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

/**
 * Parsea y valida el texto de un graph.json. No lanza: los errores de JSON o tamaño
 * vuelven como `ValidationIssue` igual que los del esquema.
 */
export function parseGraphJson(
  text: string,
  { maxBytes = DEFAULT_MAX_BYTES }: { maxBytes?: number } = {},
): ValidationResult {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) {
    const message = `archivo demasiado grande: ${bytes} bytes (máximo ${maxBytes})`;
    return { ok: false, errors: [{ path: "/", message }], warnings: [] };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [{ path: "/", message: jsonErrorMessage(error) }], warnings: [] };
  }
  return validateGraph(data);
}

/**
 * Mensaje de un error de `JSON.parse` sin citar el archivo: el de V8 incluye un trozo del texto
 * (`"CONTENIDO"... is not valid JSON`), que puede ser privado (ADR-009). Solo se copia la posición.
 */
function jsonErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : "";
  const lineColumn = /\(line (\d{1,9}) column (\d{1,9})\)/.exec(text);
  if (lineColumn) return `JSON inválido (línea ${lineColumn[1]}, columna ${lineColumn[2]})`;
  const position = /at position (\d{1,12})/.exec(text);
  if (position) return `JSON inválido (posición ${position[1]})`;
  return "JSON inválido";
}
