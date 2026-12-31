/**
 * Servicio del grafo (ADR-022, L3): leer, validar, indexar y calcular vistas con su layout. Es el
 * código que corre dentro del Web Worker (`graph.worker.ts`); los tests lo usan en el propio hilo.
 *
 * Caché de vistas (tarea 4.3, ADR-023, N6): cada vista se calcula una vez por grafo. Volver a una
 * vista (subir, migas, "atrás") no repite ELK. Solo se guardan las vistas que existen: su número
 * está acotado por los nodos con hijos, y un id inventado no ocupa memoria.
 */
import { parseGraphJson, type Graph, type ValidationResult } from "@infra-map/graph-schema";
import { LENSES } from "@infra-map/graph-schema/constants";
import { isUuid } from "../api/ids.ts";
import { ERROR_MESSAGES } from "../api/errors.ts";
import { fetchGraph } from "../api/http.ts";
import { buildComparison } from "../graph/comparison.ts";
import { buildDetail } from "../graph/detail.ts";
import { EXAMPLES } from "../graph/examples.ts";
import { layoutView, type LaidOutView } from "../graph/layout.ts";
import { isLens, LENS_EDGE_KINDS } from "../graph/lenses.ts";
import { readGraphFile } from "../graph/read-graph-file.ts";
import { isNodeId, isViewId } from "../graph/view-id.ts";
import { buildCoverage } from "../graph/coverage.ts";
import { buildMapNodes } from "../graph/map-nodes.ts";
import { buildOverview } from "../graph/overview.ts";
import { buildPieceHints } from "../graph/new-piece.ts";
import { buildReport } from "../graph/report.ts";
import { buildSidebar } from "../graph/sidebar.ts";
import { summarize } from "../graph/summary.ts";
import { buildView, indexGraph, type GraphIndex } from "../graph/views.ts";
import {
  failure,
  type CompareResult,
  type CompareSource,
  type GraphInfo,
  type GraphService,
  type LoadResult,
  type LoadSource,
  type WorkerRequest,
  type WorkerResponse,
} from "./protocol.ts";

export { isTrustedOrigin } from "./origin.ts";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Valida la forma de un mensaje al worker. Devuelve `undefined` si no es una petición conocida. */
export function parseRequest(data: unknown): WorkerRequest | undefined {
  if (!isObject(data) || !Number.isSafeInteger(data.id)) return undefined;
  const id = data.id as number;
  if (data.type === "view") {
    return isViewId(data.viewId) ? { id, type: "view", viewId: data.viewId } : undefined;
  }
  if (data.type === "node") {
    if (!isNodeId(data.nodeId)) return undefined;
    // La lente es opcional; si viene, tiene que ser una del contrato (tarea 5.4).
    if (data.lens === undefined) return { id, type: "node", nodeId: data.nodeId };
    return isLens(data.lens)
      ? { id, type: "node", nodeId: data.nodeId, lens: data.lens }
      : undefined;
  }
  if (!isObject(data.source)) return undefined;
  const { source } = data;
  if (data.type === "compare") {
    const { workspaceId, projectId, from, to } = source;
    return isUuid(workspaceId) && isUuid(projectId) && isUuid(from) && isUuid(to)
      ? { id, type: "compare", source: { workspaceId, projectId, from, to } }
      : undefined;
  }
  if (data.type !== "load") return undefined;
  if (source.type === "file" && source.file instanceof File) {
    return { id, type: "load", source: { type: "file", file: source.file } };
  }
  if (source.type === "example" && typeof source.id === "string") {
    return { id, type: "load", source: { type: "example", id: source.id } };
  }
  if (source.type === "api" && isUuid(source.workspaceId) && isUuid(source.projectId)) {
    const { workspaceId, projectId, analysisId } = source;
    if (analysisId !== undefined && !isUuid(analysisId)) return undefined;
    return { id, type: "load", source: { type: "api", workspaceId, projectId, analysisId } };
  }
  return undefined;
}

const NO_GRAPH = "no existe, no tienes acceso o todavía no tiene ningún análisis";

const NO_OLD_GRAPH = "ese mapa ya no está guardado o no tienes acceso";

type ReadResult = (ValidationResult | LoadResult) & { analysisId?: string | undefined };

async function read(source: LoadSource): Promise<ReadResult> {
  if (source.type === "file") return readGraphFile(source.file);
  if (source.type === "api") {
    const { workspaceId, projectId, analysisId: saved } = source;
    const response = await fetchGraph(workspaceId, projectId, saved);
    if (response.ok) {
      const { text, analysisId } = response.value;
      return { ...parseGraphJson(text), analysisId };
    }
    if (response.error !== "not_found") return failure(ERROR_MESSAGES[response.error]);
    // Un proyecto recién conectado a GitHub aún no tiene ninguno.
    return failure(saved === undefined ? NO_GRAPH : NO_OLD_GRAPH);
  }
  // Solo ejemplos de la lista: el id no se usa para construir ninguna ruta.
  const example = EXAMPLES.find((candidate) => candidate.id === source.id);
  if (!example) return failure("ejemplo desconocido");
  return parseGraphJson(await example.load());
}

/** Descarga y valida un mapa guardado; si no se puede, dice por qué. */
async function readSaved(
  { workspaceId, projectId }: CompareSource,
  analysisId: string,
): Promise<Graph | string> {
  const response = await fetchGraph(workspaceId, projectId, analysisId);
  if (!response.ok) {
    return response.error === "not_found" ? NO_OLD_GRAPH : ERROR_MESSAGES[response.error];
  }
  const result = parseGraphJson(response.value.text);
  return result.ok ? result.graph : "uno de los dos mapas no se puede leer";
}

async function compareSaved(source: CompareSource): Promise<CompareResult> {
  const [before, after] = await Promise.all([
    readSaved(source, source.from),
    readSaved(source, source.to),
  ]);
  if (typeof before === "string") return { ok: false, message: before };
  if (typeof after === "string") return { ok: false, message: after };
  return { ok: true, data: buildComparison(before, after) };
}

/** Lentes con algún hallazgo o alguna arista que resaltan, en el orden del contrato. */
function lensesWithData(graph: Graph): GraphInfo["lenses"] {
  const found = new Set(graph.findings.map((finding) => finding.lens));
  return LENSES.filter(
    (lens) => found.has(lens) || graph.edges.some((edge) => LENS_EDGE_KINDS[lens].has(edge.kind)),
  );
}

function infoOf(index: GraphIndex): GraphInfo {
  const { graph } = index;
  const { project, analysis } = graph;
  return {
    project: {
      id: project.id,
      name: project.name,
      ...(project.description === undefined ? {} : { description: project.description }),
    },
    schemaVersion: graph.schemaVersion,
    generator: { name: analysis.generator.name, version: analysis.generator.version },
    generatedAt: analysis.generatedAt,
    summary: summarize(graph),
    sidebar: buildSidebar(graph),
    lenses: lensesWithData(graph),
    coverage: buildCoverage(graph),
    report: buildReport(index),
    pieces: buildPieceHints(graph),
    overview: buildOverview(graph),
    mapNodes: buildMapNodes(index, index.graph.analysis.sources),
  };
}

async function compute(index: GraphIndex, viewId: string): Promise<LaidOutView | undefined> {
  const view = buildView(index, viewId);
  return view ? layoutView(view, index.graph) : undefined;
}

export function createLocalService(): GraphService {
  let index: GraphIndex | undefined;
  /** Vistas ya pedidas de este grafo. Se guarda la promesa: dos peticiones seguidas comparten ELK. */
  let views = new Map<string, Promise<LaidOutView | undefined>>();

  return {
    load: async (source) => {
      index = undefined;
      views = new Map();
      let result: ReadResult;
      try {
        result = await read(source);
      } catch {
        // Sin el mensaje del error: puede citar el contenido del archivo (ADR-009).
        return failure("no se pudo leer el archivo");
      }
      if (!result.ok) return { ok: false, errors: result.errors, warnings: result.warnings };
      if ("info" in result) return result;
      index = indexGraph(result.graph);
      return {
        ok: true,
        info: { ...infoOf(index), analysisId: result.analysisId },
        warnings: result.warnings,
      };
    },
    view: async (viewId) => {
      if (!index) return undefined;
      const cached = views.get(viewId);
      if (cached) return cached;
      const cache = views;
      const pending = compute(index, viewId);
      cache.set(viewId, pending);
      // Solo se queda lo que existe y se pudo calcular; un fallo se puede reintentar.
      const forget = () => {
        if (cache.get(viewId) === pending) cache.delete(viewId);
      };
      void pending.then((view) => {
        if (!view) forget();
      }, forget);
      return pending;
    },
    node: async (nodeId, lens) => (index ? buildDetail(index, nodeId, lens) : undefined),
    compare: compareSaved,
    dispose: () => {
      index = undefined;
      views = new Map();
    },
  };
}

/** Atiende un mensaje del hilo principal. Nunca lanza: un fallo vuelve como `error`. */
export async function handleRequest(
  service: GraphService,
  request: WorkerRequest,
): Promise<WorkerResponse> {
  try {
    if (request.type === "load") {
      return { id: request.id, type: "load", result: await service.load(request.source) };
    }
    if (request.type === "compare") {
      return { id: request.id, type: "compare", result: await service.compare(request.source) };
    }
    if (request.type === "node") {
      const node = await service.node(request.nodeId, request.lens);
      return node ? { id: request.id, type: "node", node } : { id: request.id, type: "node" };
    }
    const view = await service.view(request.viewId);
    return view ? { id: request.id, type: "view", view } : { id: request.id, type: "view" };
  } catch {
    return { id: request.id, type: "error" };
  }
}
