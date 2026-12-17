/**
 * Lente de huellas (tarea 6A.3, ADR-040): servicios que usa el proyecto, sea cual sea su lenguaje.
 *
 * - **Variables de entorno** (H2, H3): solo sus nombres, de plantillas `.env.example`, de
 *   `environment:` en docker-compose y del código (`process.env.X`, `os.getenv("X")`,
 *   `os.Getenv("X")`). Un `.env` con valores reales nunca se lee.
 * - **Hosts conocidos** (H4): sufijos de `HOST_SUFFIXES` en plantillas, YAML y literales de código. Solo sale
 *   la clave del proveedor; el valor se descarta en `hostKeys`.
 * - **Terraform** (H5): tipos de recurso y proveedores.
 * - **Dependencias** de los detectores (npm, PyPI, Go).
 *
 * Cada servicio remoto es un nodo del nivel 1 (H6, H7): `cloud:<slug>` para nubes, con el mismo
 * id que los destinos de despliegue, y `external:<clave>` para el resto. Un subservicio
 * (`aws.s3`) va como tecnología de su nube. Cada contenedor que lo usa tiene una arista `depends`
 * y un hallazgo que dice por qué (H8).
 */
import type { Edge, Finding, Tech } from "@infra-map/graph-schema";
import type { CodeLanguage } from "../../code/files.ts";
import type { CodeParser, CodeQuery, SyntaxNode } from "../../code/parser.ts";
import { scanCode, type CodeFile, type TextFile } from "../../code/scan.ts";
import type { NodeDraft } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { makeId, ROOT_ID } from "../../ids.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { compare } from "../../repo/reader.ts";
import { isEnvName, type TechCatalog, type TechInfo, type TechMatch } from "../../tech/catalog.ts";
import { loadStackAnalyserCatalog } from "../../tech/stack-analyser.ts";
import { DEPLOY_TARGETS } from "../deployment/rules.ts";
import { isPlainString, literalText } from "../syntax.ts";
import type { Lens, LensResult } from "../types.ts";
import {
  CLOUD_SLUGS,
  CLOUD_TYPES,
  ENV_ACCESSORS,
  ENV_QUERIES,
  family,
  LOCAL_ENGINES,
  MAX_ENV_NAMES_PER_FILE,
  MAX_SERVICE_NODES,
  SERVICE_NODE_TYPES,
  STRING_QUERIES,
} from "./rules.ts";
import {
  composeEnvNames,
  footprintFile,
  hostKeys,
  templateEnvNames,
  terraformFacts,
} from "./sources.ts";

export const FOOTPRINTS_LENS_ID = "footprints";

export interface FootprintsLensOptions {
  limits?: Partial<CodeLimits>;
  /** Catálogo de tecnologías; inyectable para tests. */
  loadCatalog?: () => Promise<TechCatalog>;
}

/** De dónde sale una huella. Decide el `ruleId` y el mensaje del hallazgo. */
type Source = "dependency" | "env" | "code-env" | "terraform" | "terraform-provider" | "host";

interface Footprint {
  owner: string;
  tech: TechMatch;
  source: Source;
  path?: string | undefined;
  line?: number | undefined;
}

export function createFootprintsLens(options: FootprintsLensOptions = {}): Lens {
  const limits: CodeLimits = { ...DEFAULT_CODE_LIMITS, ...options.limits };
  const loadCatalog = options.loadCatalog ?? loadStackAnalyserCatalog;
  return {
    id: FOOTPRINTS_LENS_ID,
    priority: 1,
    async analyze(ctx) {
      const catalog = await loadCatalog();
      const queries = await compileQueries(ctx.code);
      const system =
        ctx.nodes.find((n) => n.kind === "system" && n.parentId === undefined)?.id ?? ROOT_ID;
      const found: Footprint[] = [];
      for (const { nodeId, ecosystem, names } of ctx.dependencies) {
        for (const tech of catalog.fromDependencies(ecosystem, names)) {
          found.push({ owner: nodeId, tech, source: "dependency" });
        }
      }
      const stopped = await scanCode(
        {
          ...ctx,
          limits,
          text: {
            include: (file) => footprintFile(file) !== undefined,
            fallbackOwner: system,
            visit: (file) => found.push(...textFootprints(file, catalog)),
          },
          // Solo se parsea el código que puede leer una variable (`env`, `environ`, `Getenv`) o
          // que nombra un host conocido.
          shouldParse: (_file, text) => text.includes("env") || hostKeys(text).size > 0,
        },
        (file, root) => {
          const at = (tech: TechMatch, source: Source, line: number | undefined): Footprint => ({
            owner: file.owner,
            tech,
            source,
            path: file.file.path,
            line,
          });
          const names = envNamesInCode(file, root, queries, ctx.code);
          for (const tech of catalog.fromEnvNames(names.keys())) {
            found.push(at(tech, "code-env", names.get(tech.dependency)));
          }
          for (const [key, line] of hostsInCode(file, root, queries, ctx.code)) {
            const info = catalog.byKey(key);
            if (info) found.push(at({ ...info, dependency: "" }, "host", line));
          }
        },
      );
      const result = toResult(found, catalog, ctx.source, limits, ctx.diagnostics);
      return { ...result, truncated: stopped || result.truncated === true };
    },
  };
}

export const footprintsLens: Lens = createFootprintsLens();

// ---------------------------------------------------------------------------
// Archivos de texto
// ---------------------------------------------------------------------------

function textFootprints({ file, owner, text }: TextFile, catalog: TechCatalog): Footprint[] {
  const at = (tech: TechMatch, source: Source, line: number | undefined): Footprint => ({
    owner,
    tech,
    source,
    path: file.path,
    line,
  });
  const out: Footprint[] = [];
  const kind = footprintFile(file);
  if (kind === "env-template" || kind === "compose") {
    const names = kind === "env-template" ? templateEnvNames(text) : composeEnvNames(text);
    for (const tech of catalog.fromEnvNames(names.keys())) {
      out.push(at(tech, "env", names.get(tech.dependency)));
    }
  }
  if (kind === "terraform") {
    const { resources, providers } = terraformFacts(text);
    for (const tech of catalog.fromDependencies("terraform.resource", resources.keys())) {
      out.push(at(tech, "terraform", resources.get(tech.dependency)));
    }
    for (const tech of catalog.fromDependencies("terraform", providers.keys())) {
      out.push(at(tech, "terraform-provider", providers.get(tech.dependency)));
    }
  }
  // En el código, los hosts se buscan en sus literales (`hostsInCode`), no en el texto.
  if (kind === undefined) return out;
  for (const [key, line] of hostKeys(text)) {
    const info = catalog.byKey(key);
    if (info) out.push(at({ ...info, dependency: "" }, "host", line));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Código
// ---------------------------------------------------------------------------

interface Compiled {
  env: Map<CodeLanguage, CodeQuery>;
  strings: Map<CodeLanguage, CodeQuery>;
}

const LANGUAGES: readonly CodeLanguage[] = ["javascript", "typescript", "tsx", "python", "go"];

async function compileQueries(code: CodeParser): Promise<Compiled> {
  const compiled: Compiled = { env: new Map(), strings: new Map() };
  for (const language of LANGUAGES) {
    // oxlint-disable-next-line no-await-in-loop -- se compilan una vez, en orden fijo
    compiled.env.set(language, await code.query(language, ENV_QUERIES[family(language)]));
    // oxlint-disable-next-line no-await-in-loop -- se compilan una vez, en orden fijo
    compiled.strings.set(language, await code.query(language, STRING_QUERIES[family(language)]));
  }
  return compiled;
}

/**
 * Hosts conocidos en los literales de cadena del archivo (H4), con su línea. Solo se recorren los
 * literales si el texto nombra alguno.
 */
function hostsInCode(
  file: CodeFile,
  root: SyntaxNode,
  queries: Compiled,
  code: CodeParser,
): Map<string, number> {
  const keys = new Map<string, number>();
  const query = queries.strings.get(file.language);
  if (!query || hostKeys(root.text).size === 0) return keys;
  for (const match of code.matches(query, root, file.deadline)) {
    for (const { node } of match) {
      for (const key of hostKeys(node.text).keys()) {
        if (!keys.has(key)) keys.set(key, node.startPosition.row + 1);
      }
    }
  }
  return keys;
}

/**
 * Nombres de las variables que lee el archivo (`process.env.X`, `os.Getenv("X")`…), con la línea
 * de la primera lectura.
 */
function envNamesInCode(
  file: CodeFile,
  root: SyntaxNode,
  queries: Compiled,
  code: CodeParser,
): Map<string, number> {
  const names = new Map<string, number>();
  const query = queries.env.get(file.language);
  if (!query) return names;
  const accessors = ENV_ACCESSORS[family(file.language)];
  for (const match of code.matches(query, root, file.deadline)) {
    const object = match.find((c) => c.name === "object")?.node;
    const name = match.find((c) => c.name === "name")?.node;
    if (object === undefined || name === undefined || !accessors.has(object.text)) continue;
    const text = name.type === "property_identifier" ? name.text : stringValue(name);
    if (text !== undefined && isEnvName(text) && !names.has(text)) {
      names.set(text, name.startPosition.row + 1);
    }
    if (names.size >= MAX_ENV_NAMES_PER_FILE) break;
  }
  return names;
}

function stringValue(node: SyntaxNode): string | undefined {
  return isPlainString(node) ? literalText(node) : undefined;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Nodo de servicio de una tecnología, y la tecnología que se le cuelga si es un subservicio. */
interface Service {
  id: string;
  kind: "cloud" | "external";
  name: string;
  sub?: string | undefined;
}

/** Servicio remoto de la tecnología (H6, H7), o `undefined` si no lo es. */
export function serviceOf(tech: TechInfo, catalog: TechCatalog): Service | undefined {
  if (LOCAL_ENGINES.has(tech.key) || !SERVICE_NODE_TYPES.has(tech.type)) return undefined;
  const dot = tech.key.indexOf(".");
  const parent = dot > 0 ? catalog.byKey(tech.key.slice(0, dot)) : undefined;
  if (parent !== undefined && CLOUD_TYPES.has(parent.type) && !LOCAL_ENGINES.has(parent.key)) {
    return { ...cloudNode(parent), sub: tech.name };
  }
  if (CLOUD_TYPES.has(tech.type)) return cloudNode(tech);
  return { id: makeId("external", tech.key), kind: "external", name: tech.name };
}

function cloudNode(tech: TechInfo): Service {
  const slug = Object.hasOwn(CLOUD_SLUGS, tech.key)
    ? (CLOUD_SLUGS[tech.key] ?? tech.key)
    : tech.key;
  // Mismo nombre que el destino de despliegue con ese slug, para que no dependa de qué lente llega.
  const name = DEPLOY_TARGETS.find((t) => t.slug === slug)?.name ?? tech.name;
  return { id: makeId("cloud", slug), kind: "cloud", name };
}

function message(footprint: Footprint): string {
  const { tech, source } = footprint;
  switch (source) {
    case "dependency":
      return `${tech.name}: dependencia ${tech.dependency}`;
    case "env":
      return `${tech.name}: variable de entorno ${tech.dependency}`;
    case "code-env":
      return `${tech.name}: el código lee la variable ${tech.dependency}`;
    case "terraform":
      return `${tech.name}: recurso de Terraform ${tech.dependency}`;
    case "terraform-provider":
      return `${tech.name}: proveedor de Terraform`;
    case "host":
      return `${tech.name}: host del proveedor en la configuración o el código`;
  }
}

function serviceNode(
  id: string,
  kind: Service["kind"],
  name: string,
  tech: ReadonlySet<string>,
): NodeDraft {
  const node: NodeDraft = { id, kind, name };
  if (tech.size > 0) node.tech = [...tech].toSorted(compare).map((n): Tech => ({ name: n }));
  return node;
}

function toResult(
  found: readonly Footprint[],
  catalog: TechCatalog,
  source: string,
  limits: CodeLimits,
  diagnostics: Pick<Diagnostics, "warn">,
): LensResult {
  let truncated = false;
  const services = new Map<string, { kind: Service["kind"]; name: string; tech: Set<string> }>();
  const edges = new Map<string, Edge>();
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const perNode = new Map<string, number>();
  for (const footprint of found) {
    const service = serviceOf(footprint.tech, catalog);
    if (service === undefined) continue;
    let entry = services.get(service.id);
    if (entry === undefined) {
      if (services.size >= MAX_SERVICE_NODES) {
        if (!truncated) {
          diagnostics.warn("code-limit", `máximo ${MAX_SERVICE_NODES} servicios externos`);
        }
        truncated = true;
        continue;
      }
      entry = { kind: service.kind, name: service.name, tech: new Set() };
      services.set(service.id, entry);
    }
    if (service.sub !== undefined) entry.tech.add(service.sub);
    const { owner } = footprint;
    const edgeKey = `${owner}\0${service.id}`;
    if (!edges.has(edgeKey)) {
      edges.set(edgeKey, { from: owner, to: service.id, kind: "depends", label: "Usa" });
    }
    // Un hallazgo por contenedor y tecnología: la primera huella (dependencias, luego archivos).
    const findingKey = `${owner}\0${footprint.tech.key}`;
    if (seen.has(findingKey)) continue;
    seen.add(findingKey);
    const used = perNode.get(owner) ?? 0;
    perNode.set(owner, used + 1);
    if (used >= limits.maxFindingsPerNode) continue;
    findings.push({
      nodeId: owner,
      lens: service.kind === "cloud" ? "deployment" : "communication",
      severity: "ok",
      message: message(footprint),
      ruleId: `footprints/${footprint.source}`,
      ...(footprint.path === undefined
        ? {}
        : {
            location: {
              repo: source,
              path: footprint.path,
              ...(footprint.line === undefined ? {} : { line: footprint.line }),
            },
          }),
    });
  }
  const nodes: NodeDraft[] = [...services]
    .toSorted(([a], [b]) => compare(a, b))
    .map(([id, { kind, name, tech }]) => serviceNode(id, kind, name, tech));
  return {
    nodes,
    edges: [...edges.values()].toSorted((a, b) => compare(a.from, b.from) || compare(a.to, b.to)),
    findings,
    truncated,
  };
}
