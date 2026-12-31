/**
 * Cobertura del análisis para la web (tarea 6A.1, ADR-038, K6): qué partes del repo no se
 * entendieron. La calcula el Web Worker al cargar el grafo y viaja en `GraphInfo`; la ficha de un
 * nodo trae además sus propios huecos (`gapsOf`).
 *
 * - Los huecos se ordenan de más a menos archivos y se envían como mucho `MAX_COVERAGE_GAPS`: el
 *   mensaje al hilo principal no crece con un grafo hostil.
 * - Un grafo sin `coverage` (anterior a 0.5.0 o hecho a mano) no muestra nada: no se sabe qué se
 *   entendió, y no se inventa.
 *
 * Es lógica pura: se prueba en Node. Todo el texto se pinta como texto (ADR-009).
 */
import type { CoverageGap, CoverageLanguage, CoverageReason, Graph } from "@infra-map/graph-schema";

/** Huecos que se envían al hilo principal. */
export const MAX_COVERAGE_GAPS = 100;

/** Huecos por nodo en la ficha de detalle. */
export const MAX_NODE_GAPS = 50;

/** Texto de cada motivo, para alguien que no programa. */
export const COVERAGE_REASON_LABELS: Readonly<Record<CoverageReason, string>> = {
  "unsupported-language": "Lenguaje que aún no se analiza",
  "unsupported-manifest": "Manifiesto que aún no se lee",
  "no-owner": "Código fuera de toda app",
  limit: "No se leyó por un límite del análisis",
  skipped: "No se pudo leer o analizar",
};

export type ViewGap = Omit<CoverageGap, "repo">;

export interface CoverageData {
  complete: boolean;
  languages: CoverageLanguage[];
  /** De más a menos archivos, como mucho `MAX_COVERAGE_GAPS`. */
  gaps: ViewGap[];
  /** Total de huecos (puede ser mayor que `gaps.length`). */
  gapCount: number;
}

function byFiles(a: CoverageGap, b: CoverageGap): number {
  return (
    b.files - a.files || a.path.localeCompare(b.path, "es") || a.reason.localeCompare(b.reason)
  );
}

function toViewGap({ path, reason, language, files, nodeId }: CoverageGap): ViewGap {
  return {
    path,
    reason,
    files,
    ...(language === undefined ? {} : { language }),
    ...(nodeId === undefined ? {} : { nodeId }),
  };
}

/** Cobertura para la barra lateral y la cabecera, o `undefined` si el grafo no la trae. */
export function buildCoverage(graph: Graph): CoverageData | undefined {
  const coverage = graph.coverage;
  if (coverage === undefined) return undefined;
  return {
    complete: coverage.complete,
    languages: coverage.languages.map(({ name, files, status }) => ({ name, files, status })),
    gaps: coverage.gaps.toSorted(byFiles).slice(0, MAX_COVERAGE_GAPS).map(toViewGap),
    gapCount: coverage.gaps.length,
  };
}

/** Lenguajes del repo que no se leen, o solo en parte: con alguno no se puede decir que se entendió todo (ADR-070). */
export const shallowLanguages = ({ languages }: CoverageData): string[] =>
  languages.filter(({ status }) => status !== "analyzed").map(({ name }) => name);

/** Huecos de un nodo para su ficha, de más a menos archivos. */
export function gapsOf(graph: Graph, nodeId: string): ViewGap[] {
  return (graph.coverage?.gaps ?? [])
    .filter((gap) => gap.nodeId === nodeId)
    .toSorted(byFiles)
    .slice(0, MAX_NODE_GAPS)
    .map(toViewGap);
}

/** `true` si hay algo que avisar: huecos o un análisis cortado. */
export function hasCoverageIssues(coverage: CoverageData | undefined): boolean {
  return coverage !== undefined && (coverage.gapCount > 0 || !coverage.complete);
}
