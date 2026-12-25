/**
 * Parser de `.infra-map.yaml`, el override del usuario (tarea 3.6, ADR-019).
 *
 * El archivo viene del repo analizado, así que es entrada no confiable (ADR-009), aunque lo
 * escriba el usuario:
 * - Se lee con `parseYaml` (YAML 1.2 `core`, sin tags propios) y con un tope de 256 KiB.
 * - Arriba solo se admiten `version: 1`, `nodes`, `edges` y `hide`, con topes de entradas. Si
 *   algo de eso falla, se ignora el archivo entero.
 * - Cada entrada se valida por separado con un esquema estricto: un campo desconocido, un valor
 *   fuera de formato o algo con forma de secreto descarta solo esa entrada.
 * - Los problemas se describen por su posición (`nodes[3]`), nunca citando el contenido.
 */
import { EDGE_KINDS, ID_MAX_LENGTH, ID_PATTERN, NODE_KINDS } from "@infra-map/graph-schema";
import type { EdgeKind, NodeKind, Tech } from "@infra-map/graph-schema";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { looksLikeSecret } from "./secrets.ts";
import { safeVersion } from "./version.ts";
import { parseYaml } from "./yaml.ts";

/** Id del nodo sistema (nivel 1), que crea el ensamblador del analizador. */
export const SYSTEM_NODE_ID = "system";

/** Tope del archivo en bytes UTF-8: el parser es síncrono y el plazo de 60 s no lo corta. */
export const OVERRIDE_MAX_BYTES = 256 * 1024;
export const OVERRIDE_MAX_NODES = 500;
export const OVERRIDE_MAX_EDGES = 2000;
export const OVERRIDE_MAX_HIDE = 500;

const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;
const URL_MAX = 2000;

const Id = Type.String({ minLength: 1, maxLength: ID_MAX_LENGTH, pattern: ID_PATTERN });
const Text = (maxLength: number) => Type.String({ minLength: 1, maxLength });

/** Nombre de tecnología: corto, sin espacios al principio y con caracteres habituales. */
const TECH_NAME = "^[A-Za-z0-9][A-Za-z0-9 .+#/_-]{0,49}$";

const TechEntry = Type.Object(
  {
    name: Type.String({ minLength: 1, maxLength: 50, pattern: TECH_NAME }),
    version: Type.Optional(Type.String({ minLength: 1, maxLength: 50 })),
  },
  { additionalProperties: false },
);

const NodeEntry = Type.Object(
  {
    id: Id,
    name: Type.Optional(Text(NAME_MAX)),
    kind: Type.Optional(Type.Enum(NODE_KINDS)),
    description: Type.Optional(Text(DESCRIPTION_MAX)),
    parentId: Type.Optional(Id),
    url: Type.Optional(Text(URL_MAX)),
    tech: Type.Optional(Type.Array(TechEntry, { minItems: 1, maxItems: 100 })),
  },
  { additionalProperties: false },
);

const EdgeEntry = Type.Object(
  {
    from: Id,
    to: Id,
    kind: Type.Enum(EDGE_KINDS),
    label: Type.Optional(Text(NAME_MAX)),
  },
  { additionalProperties: false },
);

const TopLevel = Type.Object(
  {
    version: Type.Literal(1),
    nodes: Type.Optional(Type.Array(Type.Unknown(), { maxItems: OVERRIDE_MAX_NODES })),
    edges: Type.Optional(Type.Array(Type.Unknown(), { maxItems: OVERRIDE_MAX_EDGES })),
    hide: Type.Optional(Type.Array(Type.Unknown(), { maxItems: OVERRIDE_MAX_HIDE })),
  },
  { additionalProperties: false },
);

/** Corrección o nodo nuevo. Solo lleva los campos que el usuario escribió. */
export interface OverrideNode {
  id: string;
  name?: string;
  kind?: NodeKind;
  description?: string;
  parentId?: string;
  url?: string;
  tech?: Tech[];
}

export interface OverrideEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  label?: string;
}

export type ParsedOverride =
  | {
      ok: true;
      nodes: OverrideNode[];
      edges: OverrideEdge[];
      hide: string[];
      /** Entradas descartadas o dudosas, descritas por su posición. */
      problems: string[];
    }
  | { ok: false; reason: string };

export function parseOverride(text: string): ParsedOverride {
  if (Buffer.byteLength(text, "utf8") > OVERRIDE_MAX_BYTES) {
    return { ok: false, reason: `pasa de ${OVERRIDE_MAX_BYTES} bytes` };
  }
  const value = parseYaml(text);
  if (value === undefined) return { ok: false, reason: "no es YAML válido" };
  if (!Value.Check(TopLevel, value)) {
    return {
      ok: false,
      reason:
        "formato no reconocido (se espera version: 1 y, como mucho, " +
        `${OVERRIDE_MAX_NODES} nodes, ${OVERRIDE_MAX_EDGES} edges y ${OVERRIDE_MAX_HIDE} hide)`,
    };
  }

  const problems: string[] = [];
  const nodes = new Map<string, OverrideNode>();
  for (const [i, entry] of (value.nodes ?? []).entries()) {
    const node = toNode(entry);
    if (typeof node === "string") {
      problems.push(`nodes[${i}] ${node}; se ignora`);
      continue;
    }
    if (nodes.has(node.id)) problems.push(`nodes[${i}] repite un id anterior; gana esta entrada`);
    nodes.set(node.id, node);
  }

  const edges: OverrideEdge[] = [];
  for (const [i, entry] of (value.edges ?? []).entries()) {
    const edge = toEdge(entry);
    if (typeof edge === "string") problems.push(`edges[${i}] ${edge}; se ignora`);
    else edges.push(edge);
  }

  const hide = new Set<string>();
  for (const [i, entry] of (value.hide ?? []).entries()) {
    if (!Value.Check(Id, entry) || entry === SYSTEM_NODE_ID || looksLikeSecret(entry)) {
      problems.push(`hide[${i}] no es un id válido; se ignora`);
    } else {
      hide.add(entry);
    }
  }

  return { ok: true, nodes: [...nodes.values()], edges, hide: [...hide], problems };
}

/** El nodo validado, o el motivo por el que se descarta (sin citar el contenido). */
function toNode(entry: unknown): OverrideNode | string {
  if (!Value.Check(NodeEntry, entry)) return "no cumple el formato";
  if (looksLikeSecret(JSON.stringify(entry))) return "parece contener un secreto";
  const { id, name, kind, description, parentId, url, tech } = entry;
  const fields = [name, kind, description, parentId, url, tech];
  if (fields.every((f) => f === undefined)) return "no cambia nada";
  if (name !== undefined && !isCleanText(name, false)) return "tiene un name no válido";
  if (description !== undefined && !isCleanText(description, true)) {
    return "tiene una description no válida";
  }
  if (url !== undefined && !isPlainHttpUrl(url)) return "tiene una url no válida";
  if (parentId === id) return "es su propio padre";
  if (id === SYSTEM_NODE_ID && [name, kind, parentId, url].some((f) => f !== undefined)) {
    return "cambia algo más que tech o description del sistema";
  }
  const techList: Tech[] = [];
  for (const t of tech ?? []) {
    if (t.version === undefined) {
      techList.push({ name: t.name });
      continue;
    }
    const version = safeVersion(t.version);
    if (version === undefined) return "tiene una versión de tecnología no válida";
    techList.push({ name: t.name, version });
  }
  return {
    id,
    ...(name === undefined ? {} : { name: name.trim() }),
    ...(kind === undefined ? {} : { kind }),
    ...(description === undefined ? {} : { description: description.trim() }),
    ...(parentId === undefined ? {} : { parentId }),
    ...(url === undefined ? {} : { url }),
    ...(techList.length === 0 ? {} : { tech: techList }),
  };
}

function toEdge(entry: unknown): OverrideEdge | string {
  if (!Value.Check(EdgeEntry, entry)) return "no cumple el formato";
  if (looksLikeSecret(JSON.stringify(entry))) return "parece contener un secreto";
  const { from, to, kind, label } = entry;
  if (from === to) return "une un nodo consigo mismo";
  if (label !== undefined && !isCleanText(label, false)) return "tiene un label no válido";
  return { from, to, kind, ...(label === undefined ? {} : { label: label.trim() }) };
}

/**
 * Texto sin caracteres de control (salvo saltos de línea si `multiline`) ni controles de
 * dirección Unicode, que podrían hacer que la web muestre algo distinto de lo que dice el texto.
 */
function isCleanText(text: string, multiline: boolean): boolean {
  if (text.trim().length === 0) return false;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x0a && multiline) continue;
    if (code < 0x20 || code === 0x7f) return false;
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return false;
  }
  return true;
}

/** URL `http(s)` sin credenciales ni espacios. */
function isPlainHttpUrl(text: string): boolean {
  if (!/^https?:\/\/\S+$/.test(text)) return false;
  try {
    const url = new URL(text);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.username === "" &&
      url.password === "" &&
      url.hostname !== ""
    );
  } catch {
    return false;
  }
}
