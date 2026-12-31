/**
 * Informe en lenguaje simple (tarea 6B.1, ADR-047): el semáforo del proyecto y sus problemas. Lo
 * calcula el Web Worker al cargar el grafo y viaja en `GraphInfo`.
 *
 * Qué es un problema, su nivel y el semáforo se deciden en `graph-schema/src/problems.ts`, que comparte con
 * la API. Aquí se añaden los textos y los lugares:
 *
 * - **Problema** (F2): los avisos (`warn` y `error`) de una misma regla, con los lugares donde
 *   aparece. Sin ficha para la regla, se agrupan por mensaje y se muestra el mensaje original:
 *   nunca se oculta un aviso.
 * - **Nivel** (F4): un `error` es urgente; un `warn`, lo que diga su ficha (sin ficha, importante).
 * - **Semáforo** (F4, F5): rojo con algo urgente; amarillo con algo importante; gris si no hay
 *   problemas pero falta código por analizar (ADR-067); verde en otro caso, aunque haya mejoras.
 * - **Orden** (F6): nivel, seguridad primero, más lugares primero y, a igualdad, la clave. El mismo
 *   grafo da siempre el mismo orden.
 *
 * Los topes acotan el mensaje al hilo principal con un grafo hostil; los totales no se recortan.
 * Es lógica pura: se prueba en Node. Todo el texto se pinta como texto (ADR-009).
 */
import type { Finding, Lens } from "@infra-map/graph-schema";
import {
  findProblems,
  PROBLEM_LEVELS,
  summarizeProblems,
  type HealthSummary,
  type Problem,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import {
  reportCard,
  reportFix,
  type ReportCard,
  type ReportFix,
} from "@infra-map/graph-schema/report-cards";
import { hasCurrentRules } from "@infra-map/graph-schema/scope";
import { OUTDATED_NOTE, reviewScope, type ReviewScope } from "@infra-map/graph-schema/review";
import { ROOT_VIEW, type GraphIndex } from "./views.ts";

/** Problemas que se envían al hilo principal. */
export const MAX_REPORT_PROBLEMS = 100;

/** Lugares que se envían de cada problema. */
export const MAX_REPORT_PLACES = 20;

/** Dónde aparece un problema y cómo verlo en el mapa. */
export interface ReportPlace {
  nodeId: string;
  nodeName: string;
  /** Vista que contiene el nodo. */
  viewId: string;
  /** Mensaje original del analizador. */
  message: string;
  path?: string;
  line?: number;
}

export interface ReportProblem {
  /** Única en el informe. */
  key: string;
  /** Regla del analizador; ausente si el grafo no la trae. */
  ruleId?: string;
  level: ProblemLevel;
  lens: Lens;
  /** De la ficha o, sin ella, el mensaje original. */
  title: string;
  /** Explicación de la ficha; ausente si la regla no tiene. */
  help?: Pick<ReportCard, "why" | "steps" | "who">;
  /** Si se puede proponer el arreglo con un PR (ADR-061). */
  fix?: ReportFix;
  /** Como mucho `MAX_REPORT_PLACES`. */
  places: ReportPlace[];
  placeCount: number;
}

export interface ReportData extends HealthSummary {
  /** Qué se buscó y qué no al hacer el mapa (ADR-070). */
  scope: ReviewScope;
  /** Aviso para mapas a los que les faltan reglas de ahora, si el título no lo dice ya. */
  outdatedNote?: string;
  /** Ordenados, con las mejoras al final; como mucho `MAX_REPORT_PROBLEMS`. */
  problems: ReportProblem[];
}

const rank = (level: ProblemLevel) => PROBLEM_LEVELS.indexOf(level);

function toPlace(index: GraphIndex, { nodeId, message, location }: Finding): ReportPlace {
  const node = index.byId.get(nodeId);
  return {
    nodeId,
    nodeName: node?.name ?? nodeId,
    viewId: node?.parentId ?? ROOT_VIEW,
    message,
    ...(location === undefined ? {} : { path: location.path }),
    ...(location?.line === undefined ? {} : { line: location.line }),
  };
}

function compareProblems(a: ReportProblem, b: ReportProblem): number {
  return (
    rank(a.level) - rank(b.level) ||
    Number(b.lens === "security") - Number(a.lens === "security") ||
    b.placeCount - a.placeCount ||
    (a.key < b.key ? -1 : 1)
  );
}

function toProblem(index: GraphIndex, { key, level, findings }: Problem): ReportProblem {
  const [first] = findings;
  const { ruleId, lens, message } = first;
  const card = reportCard(ruleId);
  const fix = reportFix(ruleId);
  return {
    key,
    ...(ruleId === undefined ? {} : { ruleId }),
    level,
    lens,
    title: card?.title ?? message,
    ...(card === undefined ? {} : { help: { why: card.why, steps: card.steps, who: card.who } }),
    ...(fix === undefined ? {} : { fix }),
    places: findings.slice(0, MAX_REPORT_PLACES).map((finding) => toPlace(index, finding)),
    placeCount: findings.length,
  };
}

export function buildReport(index: GraphIndex): ReportData {
  const { findings, coverage, analysis } = index.graph;
  const problems = findProblems(findings);
  const health = summarizeProblems(problems, coverage, analysis.rules);
  const isQuiet = health.light === "gray" || health.light === "green";
  // Sin cobertura es un mapa hecho a mano: no se puede analizar de nuevo.
  const isOutdated = coverage !== undefined && !hasCurrentRules(analysis.rules);
  return {
    ...health,
    ...(isOutdated && !(isQuiet && health.pending === "rules") && { outdatedNote: OUTDATED_NOTE }),
    scope: reviewScope(analysis.rules),
    problems: problems
      .map((problem) => toProblem(index, problem))
      .toSorted(compareProblems)
      .slice(0, MAX_REPORT_PROBLEMS),
  };
}
