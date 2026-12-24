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
import { family, type CodeLanguage } from "../../code/languages.ts";
import type { Capture, CodeParser, CodeQuery, SyntaxNode } from "../../code/parser.ts";
import { scanCode, type CodeFile } from "../../code/scan.ts";
import type { NodeDraft } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { makeId } from "../../ids.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { compare } from "../../repo/reader.ts";
import type { Lens, LensResult } from "../types.ts";
import {
  HTTP_METHODS,
  INSTANCE_FACTORIES,
  QUERIES,
  RULES,
  TRACKED_MODULES,
  type CommunicationRule,
  type RuleShape,
} from "./rules.ts";
import {
  captureNode,
  captureText,
  literalText,
  resolveCallee,
  resolveFileImports,
  unquote,
  type ImportTracking,
} from "../syntax.ts";
import { isExternalHost, normalizeTarget, type Scheme, type Target } from "./urls.ts";

export const COMMUNICATION_LENS_ID = "communication";

const TRACKING: ImportTracking = { modules: TRACKED_MODULES, factories: INSTANCE_FACTORIES };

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
      const queries: Compiled = new Map();
      const hits: Hit[] = [];
      let truncated = false;
      const prepare = (language: CodeLanguage) => compileQueries(ctx.code, language, queries);
      const stopped = await scanCode({ ...ctx, limits, prepare }, (file, root) => {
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

/** Compila las consultas de un lenguaje (una vez, al ver su primer archivo). */
async function compileQueries(
  code: CodeParser,
  language: CodeLanguage,
  compiled: Compiled,
): Promise<void> {
  const byShape = new Map<RuleShape | "imports", CodeQuery>();
  for (const [shape, source] of Object.entries(QUERIES[family(language)])) {
    if (source === "") continue;
    // oxlint-disable-next-line no-await-in-loop -- se compilan una vez, en orden fijo
    byShape.set(shape as RuleShape | "imports", await code.query(language, source));
  }
  compiled.set(language, byShape);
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
  const bindings = resolveFileImports(family(file.language), run("imports"), TRACKING);
  const rules = RULES.filter((rule) => rule.languages.includes(file.language));

  const hits: Hit[] = [];
  const shapes = [
    "first-arg",
    "new-first-arg",
    "option",
    "second-arg",
    "third-arg",
    "method-first-arg",
  ] as const;
  for (const shape of shapes) {
    const shapeRules = rules.filter((rule) => rule.shape === shape);
    if (shapeRules.length === 0) continue;
    for (const match of run(shape)) {
      const hit = toHit(match, shapeRules, bindings, file);
      if (hit) hits.push(hit);
    }
  }
  return hits.toSorted((a, b) => a.line - b.line || compare(a.rule.id, b.rule.id));
}

function toHit(
  match: readonly Capture[],
  rules: readonly CommunicationRule[],
  bindings: ReadonlyMap<string, string>,
  file: CodeFile,
): Hit | undefined {
  const callee = calleeOf(match, rules, bindings);
  if (callee === undefined) return undefined;
  const key = captureText(match, "key");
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
  // Último segmento: `axios.get`, `reqwest::get`.
  const last = callee.split(/\.|::/).at(-1) ?? callee;
  return {
    owner: file.owner,
    rule,
    method: HTTP_METHODS.has(last.toLowerCase()) ? last.toUpperCase() : undefined,
    target,
    path: file.file.path,
    line: url.startPosition.row + 1,
  };
}

/**
 * Nombre resuelto de la llamada. En `method-first-arg` (ADR-039) es `<módulo>.<método>` con un
 * módulo que el archivo importa; si varios encajan, gana el que nombra el receptor de la llamada
 * (`new Retrofit.Builder().baseUrl(…)`, ADR-046) y, si ninguno, el primero por el orden de las
 * reglas. En el resto, el de `resolveCallee`.
 */
function calleeOf(
  match: readonly Capture[],
  rules: readonly CommunicationRule[],
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  if (rules[0]?.shape !== "method-first-arg") return resolveCallee(match, bindings);
  const method = captureNode(match, "method");
  if (method === undefined) return undefined;
  const suffix = `.${method.text}`;
  const imported = new Map<string, string>();
  for (const [local, module] of bindings) if (module !== "") imported.set(module, local);
  const candidates = rules
    .flatMap((rule) => rule.callees)
    .filter((callee) => callee.endsWith(suffix) && imported.has(callee.slice(0, -suffix.length)));
  if (candidates.length <= 1) return candidates[0];
  const named = receiverNames(method);
  return (
    candidates.find((callee) => named.has(imported.get(callee.slice(0, -suffix.length)) ?? "")) ??
    candidates[0]
  );
}

/** Máximo de caracteres del receptor en los que se buscan nombres. */
const MAX_RECEIVER_CHARS = 512;

/** Nombres que aparecen en el receptor de un método (`a.b().c` en `a.b().c.m(…)`). */
function receiverNames(method: SyntaxNode): Set<string> {
  // En C#, `For<IApi>` es un `generic_name` dentro del acceso.
  const call = method.parent?.type === "generic_name" ? method.parent.parent : method.parent;
  const receiver =
    call?.childForFieldName("object") ??
    call?.childForFieldName("operand") ??
    call?.childForFieldName("expression");
  const text = receiver?.text.slice(0, MAX_RECEIVER_CHARS) ?? "";
  return new Set(text.match(/[A-Za-z_]\w*/g));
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
