/**
 * Lente de comunicación (tarea 5.2, ADR-028): clientes HTTP, URLs base y endpoints consumidos.
 *
 * Por cada archivo de código de un contenedor (`scanCode`):
 * 1. Resuelve los imports de los clientes que sigue (`TRACKED_MODULES`) y sus instancias.
 * 2. Busca las llamadas de las reglas (`RULES`) cuyo literal es una URL o una ruta.
 * 3. Normaliza el literal con un formato estricto (`normalizeTarget`).
 *
 * Salida:
 * - Un hallazgo `communication` (`ok`) por endpoint, URL base o WebSocket distinto, sobre el
 *   contenedor y con su ubicación. Como mucho `maxFindingsPerNode` por nodo.
 * - Una arista si el host se resuelve con certeza: un alias de los detectores (servicio de
 *   docker-compose) o un host externo, que crea el nodo `external:<host>` (como mucho
 *   `maxExternalNodes`). Tipo por esquema: `https`, `http` (sin TLS) o `websocket`.
 */
import type { Edge, EdgeKind, Finding } from "@infra-map/graph-schema";
import type { CodeLanguage } from "../../code/files.ts";
import type { Capture, CodeParser, CodeQuery, SyntaxNode } from "../../code/parser.ts";
import { scanCode, type CodeFile } from "../../code/scan.ts";
import type { NodeDraft } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { makeId } from "../../ids.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { compare } from "../../repo/reader.ts";
import type { Lens, LensResult } from "../types.ts";
import {
  family,
  HTTP_METHODS,
  INSTANCE_FACTORIES,
  QUERIES,
  RULES,
  TRACKED_MODULES,
  type CommunicationRule,
  type RuleShape,
} from "./rules.ts";
import { DYNAMIC, isExternalHost, normalizeTarget, type Scheme, type Target } from "./urls.ts";

export const COMMUNICATION_LENS_ID = "communication";

export interface CommunicationLensOptions {
  limits?: Partial<CodeLimits>;
}

/** Literal encontrado, ya normalizado, con su contenedor y ubicación. */
interface Hit {
  owner: string;
  rule: CommunicationRule;
  method: string | undefined;
  target: Target;
  path: string;
  line: number;
}

export function createCommunicationLens(options: CommunicationLensOptions = {}): Lens {
  const limits: CodeLimits = { ...DEFAULT_CODE_LIMITS, ...options.limits };
  return {
    id: COMMUNICATION_LENS_ID,
    priority: 1,
    async analyze(ctx) {
      const queries = await compileQueries(ctx.code);
      const hits: Hit[] = [];
      let truncated = false;
      const stopped = await scanCode({ ...ctx, limits }, (file, root) => {
        const found = fileHits(file, root, queries, ctx.code);
        if (found.length > limits.maxMatchesPerFile) {
          ctx.diagnostics.warn(
            "code-limit",
            `máximo ${limits.maxMatchesPerFile} llamadas por archivo`,
            file.file.path,
          );
          truncated = true;
        }
        hits.push(...found.slice(0, limits.maxMatchesPerFile));
      });
      const result = toResult(hits, ctx.source, ctx.hostAliases, limits, ctx.diagnostics);
      return { ...result, truncated: stopped || truncated || result.truncated === true };
    },
  };
}

export const communicationLens: Lens = createCommunicationLens();

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

type Compiled = Map<CodeLanguage, Map<RuleShape | "imports", CodeQuery>>;

const LANGUAGES: readonly CodeLanguage[] = ["javascript", "typescript", "tsx", "python"];

async function compileQueries(code: CodeParser): Promise<Compiled> {
  const compiled: Compiled = new Map();
  for (const language of LANGUAGES) {
    const byShape = new Map<RuleShape | "imports", CodeQuery>();
    for (const [shape, source] of Object.entries(QUERIES[family(language)])) {
      if (source === "") continue;
      // oxlint-disable-next-line no-await-in-loop -- se compilan una vez, en orden fijo
      byShape.set(shape as RuleShape | "imports", await code.query(language, source));
    }
    compiled.set(language, byShape);
  }
  return compiled;
}

// ---------------------------------------------------------------------------
// Un archivo
// ---------------------------------------------------------------------------

function fileHits(file: CodeFile, root: SyntaxNode, queries: Compiled, code: CodeParser): Hit[] {
  const byShape = queries.get(file.language);
  if (!byShape) return [];
  const run = (shape: RuleShape | "imports"): Capture[][] => {
    const query = byShape.get(shape);
    return query ? code.matches(query, root, file.deadline) : [];
  };
  const bindings = resolveImports(run("imports"));
  const rules = RULES.filter((rule) => rule.languages.includes(file.language));

  const hits: Hit[] = [];
  for (const shape of ["first-arg", "new-first-arg", "option"] as const) {
    const shapeRules = rules.filter((rule) => rule.shape === shape);
    if (shapeRules.length === 0) continue;
    for (const match of run(shape)) {
      const hit = toHit(match, shapeRules, bindings, file);
      if (hit) hits.push(hit);
    }
  }
  return hits.toSorted((a, b) => a.line - b.line || compare(a.rule.id, b.rule.id));
}

/**
 * Nombre local → nombre resuelto (`axios`, `httpx.AsyncClient`). `""` marca un nombre importado
 * de un módulo que no se sigue: tapa un global con el mismo nombre (`import fetch from "./x"`).
 */
function resolveImports(matches: readonly Capture[][]): Map<string, string> {
  const bindings = new Map<string, string>();
  const instances: Capture[][] = [];
  for (const match of matches) {
    const module = text(match, "module");
    if (module === undefined) {
      instances.push(match);
      continue;
    }
    const root = module.split(".")[0] ?? module;
    const tracked = TRACKED_MODULES.has(root);
    const name = text(match, "name");
    const local = text(match, "local") ?? name ?? root;
    if (name !== undefined) bindings.set(local, tracked ? `${module}.${name}` : "");
    else bindings.set(local, tracked ? (text(match, "local") === undefined ? root : module) : "");
  }
  // `const api = axios.create()`: la instancia se usa como el módulo.
  for (const match of instances) {
    const local = text(match, "local");
    const callee = resolveMember(text(match, "object"), text(match, "property"), bindings);
    if (local !== undefined && callee !== undefined && INSTANCE_FACTORIES.has(callee)) {
      bindings.set(local, callee.slice(0, callee.lastIndexOf(".")));
    }
  }
  return bindings;
}

function toHit(
  match: readonly Capture[],
  rules: readonly CommunicationRule[],
  bindings: ReadonlyMap<string, string>,
  file: CodeFile,
): Hit | undefined {
  const callee = resolveCallee(match, bindings);
  if (callee === undefined) return undefined;
  const key = text(match, "key");
  const rule = rules.find(
    (r) =>
      r.callees.includes(callee) &&
      (r.shape !== "option" || (key !== undefined && unquote(key) === r.option)),
  );
  const url = match.find((c) => c.name === "url")?.node;
  if (!rule || !url) return undefined;
  const literal = literalText(url);
  const target = literal === undefined ? undefined : normalizeTarget(literal);
  if (target === undefined) return undefined;
  const last = callee.slice(callee.lastIndexOf(".") + 1);
  return {
    owner: file.owner,
    rule,
    method: HTTP_METHODS.has(last) ? last.toUpperCase() : undefined,
    target,
    path: file.file.path,
    line: url.startPosition.row + 1,
  };
}

function resolveCallee(
  match: readonly Capture[],
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  const callee = text(match, "callee");
  if (callee !== undefined) {
    const bound = bindings.get(callee);
    if (bound === "") return undefined;
    return bound ?? callee;
  }
  return resolveMember(text(match, "object"), text(match, "property"), bindings);
}

/** `objeto.propiedad`, solo si el objeto viene de un import que se sigue. */
function resolveMember(
  object: string | undefined,
  property: string | undefined,
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  if (object === undefined || property === undefined) return undefined;
  const bound = bindings.get(object);
  return bound ? `${bound}.${property}` : undefined;
}

function text(match: readonly Capture[], name: string): string | undefined {
  return match.find((c) => c.name === name)?.node.text;
}

/** Quita las comillas de una clave de objeto escrita como cadena (`"baseURL"`). */
function unquote(key: string): string {
  return /^["'].*["']$/.test(key) ? key.slice(1, -1) : key;
}

/**
 * Texto de un literal de cadena: fragmentos tal cual y `{}` en lugar de cada expresión calculada
 * (`${id}` de JS, `{id}` de las f-strings). `undefined` si no es una cadena simple.
 */
function literalText(node: SyntaxNode): string | undefined {
  if (node.type === "string" && node.namedChildren.some((c) => c?.type === "string_start")) {
    return pythonString(node);
  }
  let out = "";
  for (const child of node.namedChildren) {
    if (!child) continue;
    if (child.type === "template_substitution") out += DYNAMIC;
    else out += child.text;
  }
  return out;
}

function pythonString(node: SyntaxNode): string | undefined {
  let out = "";
  for (const child of node.namedChildren) {
    if (!child) continue;
    if (child.type === "string_content") out += child.text;
    else if (child.type === "interpolation") out += DYNAMIC;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

const EDGE_KIND: Readonly<Record<Scheme, EdgeKind>> = {
  http: "http",
  https: "https",
  ws: "websocket",
  wss: "websocket",
};

function toResult(
  hits: readonly Hit[],
  source: string,
  aliases: ReadonlyMap<string, string>,
  limits: CodeLimits,
  diagnostics: Pick<Diagnostics, "warn">,
): LensResult {
  let truncated = false;
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const perNode = new Map<string, number>();
  const edges: Edge[] = [];
  const externals = new Map<string, Scheme>();

  for (const hit of hits) {
    const message = describe(hit);
    const key = `${hit.owner}\0${hit.rule.id}\0${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const count = perNode.get(hit.owner) ?? 0;
    if (count < limits.maxFindingsPerNode) {
      perNode.set(hit.owner, count + 1);
      findings.push({
        nodeId: hit.owner,
        lens: "communication",
        severity: "ok",
        message,
        ruleId: hit.rule.id,
        location: { repo: source, path: hit.path, line: hit.line },
      });
    } else if (count === limits.maxFindingsPerNode) {
      perNode.set(hit.owner, count + 1);
      diagnostics.warn("code-limit", `${hit.owner}: máximo ${limits.maxFindingsPerNode} hallazgos`);
      truncated = true;
    }

    if (hit.target.kind !== "url") continue;
    const { host, scheme } = hit.target;
    const alias = aliases.get(host);
    if (alias === undefined && !isExternalHost(host)) continue;
    const to = alias ?? makeId("external", host);
    if (to === hit.owner) continue;
    if (alias === undefined && !externals.has(host)) externals.set(host, scheme);
    edges.push({ from: hit.owner, to, kind: EDGE_KIND[scheme], label: scheme.toUpperCase() });
  }

  // Nodos externos: los primeros `maxExternalNodes` por nombre (determinista).
  const hosts = [...externals.keys()].toSorted(compare);
  const kept = new Set(hosts.slice(0, limits.maxExternalNodes).map((h) => makeId("external", h)));
  if (hosts.length > limits.maxExternalNodes) {
    diagnostics.warn("code-limit", `máximo ${limits.maxExternalNodes} servicios externos`);
    truncated = true;
  }
  const nodes: NodeDraft[] = hosts
    .filter((host) => kept.has(makeId("external", host)))
    .map((host) => {
      const secure = externals.get(host) === "https" || externals.get(host) === "wss";
      return {
        id: makeId("external", host),
        kind: "external",
        name: host,
        url: `${secure ? "https" : "http"}://${host}`,
      };
    });
  const aliasIds = new Set(aliases.values());
  return {
    nodes,
    edges: edges.filter((e) => kept.has(e.to) || aliasIds.has(e.to)),
    findings,
    truncated,
  };
}

function describe(hit: Hit): string {
  const where = hit.target.kind === "url" ? hit.target.text : hit.target.path;
  const client = hit.rule.client;
  switch (hit.rule.role) {
    case "base-url":
      return `URL base: ${where} (${client})`;
    case "websocket":
      return `WebSocket: ${where}`;
    case "endpoint":
      return `Llama a ${hit.method === undefined ? "" : `${hit.method} `}${where} (${client})`;
  }
}
