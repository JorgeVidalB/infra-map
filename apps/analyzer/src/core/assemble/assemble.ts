/**
 * Ensamblador (ADR-012): combina lo que emiten los detectores en un `Graph` válido.
 *
 * - Crea el nodo sistema (nivel 1) y cuelga de él los nodos sin padre.
 * - Fusiona nodos con el mismo id: unión de tecnologías; en el resto de campos gana el detector
 *   de mayor prioridad. En los detectores automáticos, `module` no pisa un tipo más concreto.
 * - Del sistema solo se toman `tech` y `description`: su tipo, nombre y nivel son fijos.
 * - Los detectores no automáticos (override del usuario, ADR-019) pueden además corregir nodos
 *   con `patches` y ocultar nodos con `hide`, junto con sus descendientes y sus aristas.
 * - Calcula `level` desde `parentId`. Nodos con padre inexistente pasan al sistema; nodos a más de
 *   4 niveles o en un ciclo se descartan con advertencia. Un `external` o un `actor` sin
 *   `parentId` queda en el nivel 1, junto al sistema y no dentro de él (C4, ADR-028).
 * - Recorta textos a los límites del contrato: el contenido viene de un repo no confiable y no
 *   debe poder romper la salida.
 * - Quita aristas y hallazgos repetidos o que apuntan a nodos que no existen.
 * - Ordena todo de forma estable (mismo repo → mismo grafo) y valida con `assertGraph`.
 */
import {
  assertGraph,
  ID_MAX_LENGTH,
  ID_PATTERN,
  MAX_LEVEL,
  ROOT_VIEW_ID,
  SCHEMA_VERSION,
  type Edge,
  type Finding,
  type Graph,
  type Location,
  type Node,
  type Source,
  type Tech,
} from "@infra-map/graph-schema";
import type { Diagnostics } from "../diagnostics.ts";
import type { DetectorResult, NodeDraft, NodePatch } from "../detect/types.ts";
import { ROOT_ID } from "../ids.ts";
import { compare } from "../repo/reader.ts";

export interface DetectorOutput {
  detector: string;
  priority: number;
  result: DetectorResult;
}

export interface AssembleInput {
  project: { id: string; name: string };
  source: Source;
  generatedAt: Date;
  generator: { name: string; version: string };
  outputs: readonly DetectorOutput[];
  diagnostics: Diagnostics;
}

const VALID_ID = new RegExp(ID_PATTERN);
const SHORT = 200;
const LONG = 2000;
const PATH = 1000;
const VERSION = 50;
const MAX_TECH = 100;
/**
 * Tipos que, sin `parentId`, están fuera del sistema: nivel 1 (C4, ADR-028). `cloud` desde la 5.5
 * (ADR-031, E4): el destino de un despliegue (Cloudflare, AWS…) no es parte del sistema.
 */
const OUTSIDE_KINDS: ReadonlySet<string> = new Set(["actor", "cloud", "external"]);
/** Marca en `parents` de un nodo de nivel 1 que no es el sistema. */
const NO_PARENT = "";
/** Prioridades de los detectores automáticos: 0–99 (ADR-012). Desde 100, decide el usuario. */
const MAX_AUTOMATIC_PRIORITY = 99;

export function assemble(input: AssembleInput): Graph {
  const { diagnostics } = input;
  // Menor prioridad primero: lo que se aplica después sobrescribe.
  const outputs = input.outputs.toSorted(
    (a, b) => a.priority - b.priority || compare(a.detector, b.detector),
  );

  const root: NodeDraft = { id: ROOT_ID, kind: "system", name: clamp(input.project.name, SHORT) };
  const drafts = new Map<string, NodeDraft>([[ROOT_ID, root]]);
  const hidden = new Set<string>();
  for (const { detector, priority, result } of outputs) {
    const automatic = priority <= MAX_AUTOMATIC_PRIORITY;
    for (const warning of result.warnings ?? []) {
      diagnostics.warn(
        "detector-warning",
        `${detector}: ${clamp(warning.message, SHORT)}`,
        warning.path,
      );
    }
    for (const draft of result.nodes ?? []) {
      if (!validId(draft.id)) {
        diagnostics.warn("invalid-node", `${detector}: id de nodo no válido`);
        continue;
      }
      const current = drafts.get(draft.id);
      drafts.set(draft.id, current ? mergeNode(current, draft, automatic) : draft);
    }
    if (automatic) {
      if ((result.patches?.length ?? 0) > 0 || (result.hide?.length ?? 0) > 0) {
        diagnostics.warn("invalid-node", `${detector}: solo el override puede corregir u ocultar`);
      }
      continue;
    }
    for (const patch of result.patches ?? []) {
      applyPatch(drafts, patch, detector, diagnostics);
    }
    for (const id of result.hide ?? []) {
      if (validId(id) && id !== ROOT_ID) hidden.add(id);
      else diagnostics.warn("invalid-node", `${detector}: no se puede ocultar ese nodo`);
    }
  }
  // El sistema solo acepta tecnologías y descripción: su tipo, nombre y nivel son fijos.
  const system = drafts.get(ROOT_ID) ?? root;
  drafts.set(ROOT_ID, {
    ...root,
    ...(system.tech === undefined ? {} : { tech: system.tech }),
    ...(system.description === undefined ? {} : { description: system.description }),
  });
  for (const id of hidden) {
    if (!drafts.has(id)) diagnostics.warn("invalid-node", `${id}: no existe; no se oculta`);
  }

  // Padres: si no existe, se cuelga del sistema. Externos, actores y nubes sin padre: nivel 1.
  const parents = new Map<string, string>();
  for (const [id, draft] of drafts) {
    if (id === ROOT_ID) continue;
    if (draft.parentId === undefined && OUTSIDE_KINDS.has(draft.kind)) {
      parents.set(id, NO_PARENT);
      continue;
    }
    let parent = draft.parentId ?? ROOT_ID;
    if (!drafts.has(parent)) {
      diagnostics.warn("invalid-node", `${id}: el padre ${parent} no existe; se usa el sistema`);
      parent = ROOT_ID;
    }
    parents.set(id, parent);
  }

  const nodes: Node[] = [];
  const removed = new Set<string>();
  for (const [id, draft] of drafts) {
    if (isHidden(id, parents, hidden)) {
      removed.add(id);
      continue;
    }
    const level = levelOf(id, parents);
    if (level === undefined) {
      diagnostics.warn("invalid-node", `${id}: más de ${MAX_LEVEL} niveles o ciclo; se descarta`);
      continue;
    }
    const parent = parents.get(id);
    nodes.push(toNode(draft, level, parent === NO_PARENT ? undefined : parent));
  }
  const sortedNodes = nodes.toSorted((a, b) => a.level - b.level || compare(a.id, b.id));
  const ids = new Set(sortedNodes.map((n) => n.id));

  return assertGraph({
    schemaVersion: SCHEMA_VERSION,
    analysis: {
      generatedAt: input.generatedAt.toISOString(),
      generator: input.generator,
      sources: [input.source],
    },
    project: { id: input.project.id, name: clamp(input.project.name, SHORT) },
    nodes: sortedNodes,
    edges: collectEdges(outputs, ids, removed, diagnostics),
    findings: collectFindings(outputs, ids, removed, diagnostics),
  });
}

/** Id con la forma del contrato y que no sea el reservado de la vista raíz (contrato 0.3.0). */
function validId(id: string): boolean {
  return VALID_ID.test(id) && id.length <= ID_MAX_LENGTH && id !== ROOT_VIEW_ID;
}

/**
 * Aplica una corrección del override: sobre un nodo existente gana en todos los campos (incluso
 * `module`); si no existe, lo crea solo si trae `kind` y `name`.
 */
function applyPatch(
  drafts: Map<string, NodeDraft>,
  patch: NodePatch,
  detector: string,
  diagnostics: Diagnostics,
): void {
  if (!validId(patch.id)) {
    diagnostics.warn("invalid-node", `${detector}: id de nodo no válido`);
    return;
  }
  const current = drafts.get(patch.id);
  if (current) {
    drafts.set(patch.id, mergeNode(current, patch, false));
    return;
  }
  const { kind, name } = patch;
  if (kind === undefined || name === undefined) {
    diagnostics.warn("invalid-node", `${detector}: ${patch.id} no existe y le falta kind o name`);
    return;
  }
  drafts.set(patch.id, { ...patch, kind, name });
}

/** `true` si el nodo o alguno de sus antepasados está oculto. Acotado por si hay un ciclo. */
function isHidden(
  id: string,
  parents: ReadonlyMap<string, string>,
  hidden: ReadonlySet<string>,
): boolean {
  if (hidden.size === 0) return false;
  let current = id;
  for (let step = 0; step <= MAX_LEVEL && current !== ROOT_ID && current !== NO_PARENT; step++) {
    if (hidden.has(current)) return true;
    current = parents.get(current) ?? ROOT_ID;
  }
  return false;
}

/** Nivel C4 subiendo por los padres; `undefined` si pasa de 4 o hay un ciclo. */
function levelOf(id: string, parents: ReadonlyMap<string, string>): number | undefined {
  let current = id;
  let level = 1;
  while (current !== ROOT_ID) {
    const parent = parents.get(current) ?? ROOT_ID;
    if (parent === NO_PARENT) return level;
    level++;
    if (level > MAX_LEVEL) return undefined;
    current = parent;
  }
  return level;
}

/**
 * `automatic`: `over` viene de un detector automático. Entonces `module`, el tipo por defecto
 * (librería o sin señales), no pisa un tipo más concreto, igual que un campo vacío: Django con un
 * `package.json` solo para Tailwind sigue siendo `backend` (ADR-017, G6). El override del
 * usuario sí puede poner `module`.
 */
function mergeNode(base: NodeDraft, over: NodePatch, automatic: boolean): NodeDraft {
  const merged: NodeDraft = { ...base, ...stripUndefined(over) };
  if (automatic && over.kind === "module") merged.kind = base.kind;
  const tech = mergeTech(base.tech, over.tech);
  if (tech) merged.tech = tech;
  return merged;
}

function mergeTech(a: Tech[] | undefined, b: Tech[] | undefined): Tech[] | undefined {
  if (!a && !b) return undefined;
  const byName = new Map<string, Tech>();
  for (const tech of [...(a ?? []), ...(b ?? [])]) {
    const previous = byName.get(tech.name);
    byName.set(tech.name, tech.version === undefined && previous ? previous : tech);
  }
  return [...byName.values()];
}

function toNode(draft: NodeDraft, level: number, parentId: string | undefined): Node {
  const description = clampOptional(draft.description, LONG);
  const tech = sanitizeTech(draft.tech);
  const location = sanitizeLocation(draft.location);
  const url = sanitizeUrl(draft.url);
  return {
    id: draft.id,
    ...(parentId === undefined ? {} : { parentId }),
    level,
    kind: draft.kind,
    name: clamp(draft.name, SHORT) || draft.id,
    ...(description === undefined ? {} : { description }),
    ...(tech === undefined ? {} : { tech }),
    ...(location === undefined ? {} : { location }),
    ...(url === undefined ? {} : { url }),
    ...(draft.activity === undefined ? {} : { activity: draft.activity }),
  };
}

function sanitizeTech(list: Tech[] | undefined): Tech[] | undefined {
  if (!list || list.length === 0) return undefined;
  const byName = new Map<string, Tech>();
  for (const tech of list) {
    const name = clamp(tech.name, SHORT);
    if (!name) continue;
    const version = tech.version?.trim();
    const valid = version && version.length <= VERSION ? version : undefined;
    byName.set(name, valid === undefined ? { name } : { name, version: valid });
  }
  const sorted = [...byName.values()].toSorted((a, b) => compare(a.name, b.name));
  return sorted.length > 0 ? sorted.slice(0, MAX_TECH) : undefined;
}

function sanitizeLocation(location: Location | undefined): Location | undefined {
  if (!location) return undefined;
  const path = clamp(location.path, PATH);
  if (!path) return undefined;
  const { line } = location;
  const validLine =
    line !== undefined && Number.isSafeInteger(line) && line >= 1 ? line : undefined;
  return validLine === undefined
    ? { repo: location.repo, path }
    : { repo: location.repo, path, line: validLine };
}

function sanitizeUrl(url: string | undefined): string | undefined {
  return url !== undefined && /^https?:\/\//.test(url) && url.length <= LONG ? url : undefined;
}

function collectEdges(
  outputs: readonly DetectorOutput[],
  ids: ReadonlySet<string>,
  removed: ReadonlySet<string>,
  diagnostics: Diagnostics,
): Edge[] {
  const edges = new Map<string, Edge>();
  for (const { detector, result } of outputs) {
    for (const edge of result.edges ?? []) {
      // Las aristas de un nodo oculto desaparecen con él, sin aviso.
      if (removed.has(edge.from) || removed.has(edge.to)) continue;
      if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) {
        diagnostics.warn(
          "invalid-edge",
          `${detector}: arista ${edge.from} → ${edge.to} descartada`,
        );
        continue;
      }
      const label = clampOptional(edge.label, SHORT);
      const clean: Edge = { from: edge.from, to: edge.to, kind: edge.kind };
      if (label !== undefined) clean.label = label;
      // Mismo origen, destino y tipo = la misma arista; la etiqueta de mayor prioridad gana.
      const key = `${edge.from}\0${edge.to}\0${edge.kind}`;
      const previous = edges.get(key);
      edges.set(key, label === undefined && previous ? previous : clean);
    }
  }
  return [...edges.values()].toSorted(
    (a, b) => compare(a.from, b.from) || compare(a.to, b.to) || compare(a.kind, b.kind),
  );
}

function collectFindings(
  outputs: readonly DetectorOutput[],
  ids: ReadonlySet<string>,
  removed: ReadonlySet<string>,
  diagnostics: Diagnostics,
): Finding[] {
  const findings = new Map<string, Finding>();
  for (const { detector, result } of outputs) {
    for (const finding of result.findings ?? []) {
      if (removed.has(finding.nodeId)) continue;
      const message = clamp(finding.message, LONG);
      if (!ids.has(finding.nodeId) || !message) {
        diagnostics.warn(
          "invalid-finding",
          `${detector}: hallazgo sobre ${finding.nodeId} descartado`,
        );
        continue;
      }
      const ruleId = clampOptional(finding.ruleId, SHORT);
      const location = sanitizeLocation(finding.location);
      const clean: Finding = {
        nodeId: finding.nodeId,
        lens: finding.lens,
        severity: finding.severity,
        message,
        ...(ruleId === undefined ? {} : { ruleId }),
        ...(location === undefined ? {} : { location }),
      };
      findings.set(findingKey(clean), clean);
    }
  }
  return [...findings.values()].toSorted((a, b) => compare(findingKey(a), findingKey(b)));
}

function findingKey(f: Finding): string {
  const line = f.location?.line === undefined ? "" : String(f.location.line).padStart(10, "0");
  return [
    f.nodeId,
    f.lens,
    f.ruleId ?? "",
    f.location?.path ?? "",
    line,
    f.severity,
    f.message,
  ].join("\0");
}

/**
 * Quita espacios y recorta a `max` unidades UTF-16 (como cuenta el contrato) sin partir
 * caracteres compuestos por dos unidades (emojis). Si recorta, termina en `…`.
 */
export function clamp(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  let out = "";
  for (const char of trimmed) {
    if (out.length + char.length > max - 1) break;
    out += char;
  }
  return `${out}…`;
}

function clampOptional(text: string | undefined, max: number): string | undefined {
  if (text === undefined) return undefined;
  return clamp(text, max) || undefined;
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
