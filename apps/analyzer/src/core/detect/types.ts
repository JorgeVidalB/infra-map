/**
 * Interfaz común de detector (ADR-003, ADR-012).
 *
 * Un detector mira el repo a través de `RepoReader` (nunca con `fs` directo) y devuelve nodos,
 * aristas y hallazgos. No conoce la jerarquía completa: emite nodos sin `level` y, si no indica
 * `parentId`, el ensamblador los cuelga del nodo sistema.
 */
import type { Edge, Finding, Node } from "@infra-map/graph-schema";
import type { RepoReader } from "../repo/reader.ts";

/** Nodo tal como lo emite un detector: sin `level` (lo calcula el ensamblador). */
export type NodeDraft = Omit<Node, "level">;

export interface DetectorResult {
  nodes?: NodeDraft[];
  edges?: Edge[];
  /** Nunca deben incluir el valor de un secreto: solo tipo y ubicación (ADR-009). */
  findings?: Finding[];
}

export interface DetectContext {
  /** Acceso de solo lectura y con límites al repo. */
  repo: RepoReader;
  /** Nombre del repo en `analysis.sources`; va en `location.repo`. */
  source: string;
  /** Se aborta al vencer el tiempo; las lecturas de `repo` lanzan entonces. */
  signal: AbortSignal;
}

export interface Detector {
  /** Identificador estable (ej. `package-json`). Decide el orden de ejecución. */
  id: string;
  /**
   * Prioridad en conflictos al fusionar nodos con el mismo id: gana la mayor.
   * Detectores automáticos: 0–99. El override del usuario (`.infra-map.yaml`, tarea 3.6): 1000.
   */
  priority: number;
  detect(ctx: DetectContext): Promise<DetectorResult>;
}
