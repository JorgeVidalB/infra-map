/**
 * Interfaz de las lentes (ADR-028, L1). Una lente corre después de los detectores: recibe los
 * nodos ya ensamblados (solo lectura) y devuelve hallazgos, aristas y, si hace falta, nodos nuevos
 * (ej. `external:<host>`). Lo que devuelve pasa por el mismo ensamblador que los detectores.
 */
import type { Node, Severity } from "@infra-map/graph-schema";
import type { AlertRuleId } from "@infra-map/graph-schema/alert-rules";
import type { CodeParser } from "../code/parser.ts";
import type { DetectorResult, NodeDependencies } from "../detect/types.ts";
import type { Diagnostics } from "../diagnostics.ts";
import type { RepoReader } from "../repo/reader.ts";

export interface LensContext {
  repo: RepoReader;
  /** Nombre del repo en `analysis.sources`; va en `location.repo`. */
  source: string;
  signal: AbortSignal;
  /** Nodos que produjeron los detectores, ya ensamblados. */
  nodes: readonly Node[];
  /** Host (en minúsculas) → id del nodo, publicados por los detectores (ej. docker-compose). */
  hostAliases: ReadonlyMap<string, string>;
  /** Dependencias de ejecución por nodo, publicadas por los detectores (solo de nodos que existen). */
  dependencies: readonly NodeDependencies[];
  /** Parser compartido por las lentes de un análisis. */
  code: CodeParser;
  /** Avisos con código propio (`code-skipped`, `code-limit`). Nunca citan el contenido. */
  diagnostics: Diagnostics;
}

/**
 * Regla y severidad de un hallazgo. Solo las reglas de `AlertRuleId` pueden avisar (`warn` o
 * `error`): así el informe de la web siempre tiene su ficha (ADR-047).
 */
export type RuleVerdict =
  | { ruleId: AlertRuleId; severity: Severity }
  | { ruleId: string; severity: "ok" | "info" };

export interface LensResult extends Pick<DetectorResult, "nodes" | "edges" | "findings"> {
  /** `true` si la lente paró en un límite: el grafo es parcial. */
  truncated?: boolean;
}

export interface Lens {
  /** Identificador estable (ej. `communication`). Decide el orden de ejecución. */
  id: string;
  /** Prioridad al fusionar nodos. Por debajo de los detectores: sus nodos mandan. */
  priority: number;
  analyze(ctx: LensContext): Promise<LensResult>;
}
