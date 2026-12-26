/**
 * Informe en lenguaje simple (tarea 6B.1, ADR-047): el semáforo del proyecto y sus problemas. Lo
 * calcula el Web Worker al cargar el grafo y viaja en `GraphInfo`.
 *
 * - **Problema** (F2): los avisos (`warn` y `error`) de una misma regla, con los lugares donde
 *   aparece. Sin ficha para la regla, se agrupan por mensaje y se muestra el mensaje original:
 *   nunca se oculta un aviso.
 * - **Nivel** (F4): un `error` es urgente; un `warn`, lo que diga su ficha (sin ficha, importante).
 * - **Semáforo** (F4, F5): rojo con algo urgente; amarillo con algo importante; gris si no hay
 *   problemas pero el análisis quedó incompleto o no trae cobertura; verde en otro caso, aunque
 *   haya mejoras.
 * - **Orden** (F6): nivel, seguridad primero, más lugares primero y, a igualdad, la clave. El mismo
 *   grafo da siempre el mismo orden.
 *
 * Los topes acotan el mensaje al hilo principal con un grafo hostil; los totales no se recortan.
 * Es lógica pura: se prueba en Node. Todo el texto se pinta como texto (ADR-009).
 */
import type { Finding, Lens } from "@infra-map/graph-schema";
import { isAlert } from "./lenses.ts";
import {
  REPORT_LEVELS,
  reportCard,
  reportFix,
  type ReportCard,
  type ReportFix,
  type ReportLevel,
} from "./report-cards.ts";
import { ROOT_VIEW, type GraphIndex } from "./views.ts";

/** Problemas que se envían al hilo principal. */
export const MAX_REPORT_PROBLEMS = 100;

/** Lugares que se envían de cada problema. */
export const MAX_REPORT_PLACES = 20;

export type ReportLight = "red" | "amber" | "green" | "gray";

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
  level: ReportLevel;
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

export interface ReportData {
  light: ReportLight;
  /** Urgentes e importantes: lo que cuenta el titular. */
  problemCount: number;
  urgentCount: number;
  improvementCount: number;
  /** Ordenados, con las mejoras al final; como mucho `MAX_REPORT_PROBLEMS`. */
  problems: ReportProblem[];
}

function groupKey(finding: Finding, card: ReportCard | undefined): string {
  return card === undefined
    ? JSON.stringify([finding.lens, finding.ruleId ?? null, finding.message])
    : JSON.stringify([finding.lens, finding.ruleId]);
}

function levelOf(finding: Finding, card: ReportCard | undefined): ReportLevel {
  return finding.severity === "error" ? "urgent" : (card?.level ?? "important");
}

function rank(level: ReportLevel): number {
  return REPORT_LEVELS.indexOf(level);
}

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

function lightOf(index: GraphIndex, urgent: number, problems: number): ReportLight {
  if (urgent > 0) return "red";
  if (problems > 0) return "amber";
  return index.graph.coverage?.complete === true ? "green" : "gray";
}

export function buildReport(index: GraphIndex): ReportData {
  const byKey = new Map<string, ReportProblem>();
  for (const finding of index.graph.findings) {
    if (!isAlert(finding.severity)) continue;
    const card = reportCard(finding.ruleId);
    const key = groupKey(finding, card);
    const level = levelOf(finding, card);
    let problem = byKey.get(key);
    if (!problem) {
      const fix = reportFix(finding.ruleId);
      problem = {
        key,
        ...(finding.ruleId === undefined ? {} : { ruleId: finding.ruleId }),
        level,
        lens: finding.lens,
        title: card?.title ?? finding.message,
        ...(card === undefined
          ? {}
          : { help: { why: card.why, steps: card.steps, who: card.who } }),
        ...(fix === undefined ? {} : { fix }),
        places: [],
        placeCount: 0,
      };
      byKey.set(key, problem);
    }
    if (rank(level) < rank(problem.level)) problem.level = level;
    problem.placeCount++;
    if (problem.places.length < MAX_REPORT_PLACES) problem.places.push(toPlace(index, finding));
  }
  const all = [...byKey.values()].toSorted(compareProblems);
  const urgentCount = all.filter((problem) => problem.level === "urgent").length;
  const improvementCount = all.filter((problem) => problem.level === "improvement").length;
  const problemCount = all.length - improvementCount;
  return {
    light: lightOf(index, urgentCount, problemCount),
    problemCount,
    urgentCount,
    improvementCount,
    problems: all.slice(0, MAX_REPORT_PROBLEMS),
  };
}
