/**
 * Interfaz común de detector (ADR-003, ADR-012).
 *
 * Un detector mira el repo a través de `RepoReader` (nunca con `fs` directo) y devuelve nodos,
 * aristas y hallazgos. No conoce la jerarquía completa: emite nodos sin `level` y, si no indica
 * `parentId`, el ensamblador los cuelga del nodo sistema.
 */
import type { Edge, Finding, Node } from "@infra-map/graph-schema";
import type { RepoReader } from "../repo/reader.ts";
import type { DependencyEcosystem } from "../tech/catalog.ts";

/** Nodo tal como lo emite un detector: sin `level` (lo calcula el ensamblador). */
export type NodeDraft = Omit<Node, "level">;

/**
 * Corrección parcial de un nodo (ADR-019): solo los campos que cambian. Si el nodo no existe, se
 * crea cuando trae `kind` y `name`. Solo la aceptan los detectores no automáticos (prioridad ≥ 100).
 */
export type NodePatch = Pick<NodeDraft, "id"> & Partial<Omit<NodeDraft, "id">>;

/** Aviso de un detector. Nunca cita el contenido del repo (ADR-009). */
export interface DetectorWarning {
  message: string;
  /** Ruta relativa del archivo al que se refiere. */
  path?: string;
}

export interface DetectorResult {
  nodes?: NodeDraft[];
  edges?: Edge[];
  /** Nunca deben incluir el valor de un secreto: solo tipo y ubicación (ADR-009). */
  findings?: Finding[];
  /** Correcciones parciales. Solo de detectores no automáticos (override del usuario). */
  patches?: NodePatch[];
  /** Ids de nodos que se ocultan con sus descendientes. Solo de detectores no automáticos. */
  hide?: string[];
  warnings?: DetectorWarning[];
  /**
   * Nombres de host que resuelven a un nodo (ej. el servicio `backend` de docker-compose →
   * `app:backend`). No van al grafo: las lentes los usan para unir una URL con su nodo (ADR-028).
   */
  hostAliases?: HostAlias[];
  /**
   * Dependencias de ejecución de cada nodo, por nombre. No van al grafo: las lentes las usan para
   * saber qué librerías usa un contenedor (ADR-029, S4).
   */
  dependencies?: NodeDependencies[];
}

export interface NodeDependencies {
  nodeId: string;
  ecosystem: DependencyEcosystem;
  /** Nombres tal como los dejó el parser del manifiesto (en Python, ya normalizados). */
  names: string[];
}

export interface HostAlias {
  /** Nombre de host en minúsculas, tal como se escribiría en una URL (`backend`). */
  host: string;
  nodeId: string;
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
