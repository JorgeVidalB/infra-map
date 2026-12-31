/**
 * Contrato entre la interfaz y el Web Worker del grafo (tarea 4.2, ADR-022, L3–L4).
 *
 * El worker es el dueño del grafo: lo lee, lo valida, lo indexa y responde consultas. Al hilo
 * principal solo llegan los datos de la cabecera y la vista que se está mirando, nunca el grafo
 * entero (con 50 000 nodos, clonarlo bloquearía la pantalla igual que validarlo).
 */
import type { Lens, ValidationIssue } from "@infra-map/graph-schema";
import type { CoverageData } from "../graph/coverage.ts";
import type { ComparisonData } from "../graph/comparison.ts";
import type { NodeDetail } from "../graph/detail.ts";
import type { LaidOutView } from "../graph/layout.ts";
import type { MapNodes } from "../graph/map-nodes.ts";
import type { PieceHints } from "../graph/new-piece.ts";
import type { OverviewData } from "../graph/overview.ts";
import type { ReportData } from "../graph/report.ts";
import type { SidebarData } from "../graph/sidebar.ts";
import type { GraphSummaryData } from "../graph/summary.ts";

export type LoadSource =
  | { type: "file"; file: File }
  | { type: "example"; id: string }
  /**
   * Un grafo de un proyecto de la API: el último o, con `analysisId`, uno anterior. Lo descarga este worker, con la cookie de la sesión: el
   * texto no pasa por el hilo principal (ADR-053, L8).
   */
  | { type: "api"; workspaceId: string; projectId: string; analysisId?: string | undefined };

/** Lo que la interfaz necesita del grafo cargado, sin el contenido de sus nodos. */
export interface GraphInfo {
  /** Id de su análisis, si viene de la API: hace falta para proponer cambios (ADR-060). */
  analysisId?: string | undefined;
  project: { id: string; name: string; description?: string };
  schemaVersion: string;
  generator: { name: string; version: string };
  generatedAt: string;
  summary: GraphSummaryData;
  /** Repos y stack para la barra lateral (tarea 4.5, ADR-025), calculados al cargar. */
  sidebar: SidebarData;
  /**
   * Lentes con datos en el grafo: algún hallazgo o alguna arista que resaltan (tarea 5.4, ADR-030).
   * El selector marca las demás como "sin datos".
   */
  lenses: Lens[];
  /**
   * Qué partes del repo no se entendieron (tarea 6A.1, ADR-038). Ausente si el grafo no trae
   * `coverage` (anterior a 0.5.0 o hecho a mano).
   */
  coverage?: CoverageData | undefined;
  /** Semáforo y problemas en lenguaje simple (tarea 6B.1, ADR-047), calculados al cargar. */
  report: ReportData;
  /** Qué sugerir al añadir una pieza (ADR-062). */
  pieces: PieceHints;
  /** Qué es el proyecto, para su resumen (ADR-069). */
  overview: OverviewData;
  /** A qué piezas puede afectar una tarea (ADR-064): solo su nombre y dónde están. */
  mapNodes: MapNodes;
}

export type LoadResult =
  | { ok: true; info: GraphInfo; warnings: ValidationIssue[] }
  | { ok: false; errors: ValidationIssue[]; warnings: ValidationIssue[] };

/** Dos mapas guardados de un proyecto de la API, por su id (ADR-066). */
export interface CompareSource {
  workspaceId: string;
  projectId: string;
  from: string;
  to: string;
}

/** `message` no cita el contenido de los mapas (ADR-009). */
export type CompareResult = { ok: true; data: ComparisonData } | { ok: false; message: string };

/** Operaciones sobre el grafo. Las implementa el worker (cliente) y, en los tests, el propio hilo. */
export interface GraphService {
  /** Lee y valida un grafo; si es válido, sustituye al anterior. */
  load: (source: LoadSource) => Promise<LoadResult>;
  /** Vista con posiciones, o `undefined` si no existe o no hay grafo cargado. */
  view: (viewId: string) => Promise<LaidOutView | undefined>;
  /**
   * Ficha de un nodo para el panel de detalle (tarea 4.4), o `undefined` si no existe. Con `lens`,
   * solo los hallazgos de esa lente (tarea 5.4).
   */
  node: (nodeId: string, lens?: Lens) => Promise<NodeDetail | undefined>;
  /** Qué cambió entre dos mapas. Los descarga aparte: no toca el grafo cargado. */
  compare: (source: CompareSource) => Promise<CompareResult>;
  /** Libera el grafo. En el worker, lo termina: así se cancela una validación o un layout largos. */
  dispose: () => void;
}

export type WorkerRequestBody =
  | { type: "load"; source: LoadSource }
  | { type: "view"; viewId: string }
  | { type: "node"; nodeId: string; lens?: Lens | undefined }
  | { type: "compare"; source: CompareSource };

export type WorkerRequest = WorkerRequestBody & { id: number };

/** `error` no lleva mensaje: podría citar el contenido del archivo (ADR-009). */
export type WorkerResponse = (
  | { type: "load"; result: LoadResult }
  | { type: "view"; view?: LaidOutView }
  | { type: "node"; node?: NodeDetail }
  | { type: "compare"; result: CompareResult }
  | { type: "error" }
) & { id: number };

export function failure(message: string): LoadResult {
  return { ok: false, errors: [{ path: "/", message }], warnings: [] };
}
