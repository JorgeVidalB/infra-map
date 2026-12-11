/**
 * Servicio del grafo (ADR-022, L3): leer, validar, indexar y calcular vistas con su layout. Es el
 * código que corre dentro del Web Worker (`graph.worker.ts`); los tests lo usan en el propio hilo.
 */
import { parseGraphJson, type Graph, type ValidationResult } from "@infra-map/graph-schema";
import { EXAMPLES } from "../graph/examples.ts";
import { layoutView } from "../graph/layout.ts";
import { readGraphFile } from "../graph/read-graph-file.ts";
import { summarize } from "../graph/summary.ts";
import { buildView, indexGraph, type GraphIndex } from "../graph/views.ts";
import {
  failure,
  type GraphInfo,
  type GraphService,
  type LoadResult,
  type LoadSource,
  type WorkerRequest,
  type WorkerResponse,
} from "./protocol.ts";

/**
 * Origen aceptable para un mensaje al worker: vacío (el de un worker dedicado, que solo recibe de
 * la página que lo creó) o el del propio sitio.
 */
export function isTrustedOrigin(origin: string, ownOrigin: string): boolean {
  return origin === "" || origin === ownOrigin;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Valida la forma de un mensaje al worker. Devuelve `undefined` si no es una petición conocida. */
export function parseRequest(data: unknown): WorkerRequest | undefined {
  if (!isObject(data) || !Number.isSafeInteger(data.id)) return undefined;
  const id = data.id as number;
  if (data.type === "view") {
    return typeof data.viewId === "string" ? { id, type: "view", viewId: data.viewId } : undefined;
  }
  if (data.type !== "load" || !isObject(data.source)) return undefined;
  const { source } = data;
  if (source.type === "file" && source.file instanceof File) {
    return { id, type: "load", source: { type: "file", file: source.file } };
  }
  if (source.type === "example" && typeof source.id === "string") {
    return { id, type: "load", source: { type: "example", id: source.id } };
  }
  return undefined;
}

async function read(source: LoadSource): Promise<ValidationResult | LoadResult> {
  if (source.type === "file") return readGraphFile(source.file);
  // Solo ejemplos de la lista: el id no se usa para construir ninguna ruta.
  const example = EXAMPLES.find((candidate) => candidate.id === source.id);
  if (!example) return failure("ejemplo desconocido");
  return parseGraphJson(await example.load());
}

function infoOf(graph: Graph): GraphInfo {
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
  };
}

export function createLocalService(): GraphService {
  let index: GraphIndex | undefined;
  return {
    load: async (source) => {
      index = undefined;
      let result: ValidationResult | LoadResult;
      try {
        result = await read(source);
      } catch {
        // Sin el mensaje del error: puede citar el contenido del archivo (ADR-009).
        return failure("no se pudo leer el archivo");
      }
      if (!result.ok) return { ok: false, errors: result.errors, warnings: result.warnings };
      if ("info" in result) return result;
      index = indexGraph(result.graph);
      return { ok: true, info: infoOf(result.graph), warnings: result.warnings };
    },
    view: async (viewId) => {
      if (!index) return undefined;
      const view = buildView(index, viewId);
      return view ? layoutView(view, index.graph) : undefined;
    },
    dispose: () => {
      index = undefined;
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
    const view = await service.view(request.viewId);
    return view ? { id: request.id, type: "view", view } : { id: request.id, type: "view" };
  } catch {
    return { id: request.id, type: "error" };
  }
}
