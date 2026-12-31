import type { Graph } from "@infra-map/graph-schema";
import {
  findProblems,
  type Problem,
  PROBLEM_LEVELS,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import type { ReviewCheck, ReviewReport, Risk } from "@infra-map/graph-schema/review-report";

import { alertId, alertTitle, placesOf } from "./alerts.ts";

// Los problemas de una entrega (ADR-070): los del mapa y los hallazgos de la última revisión cerrada, en una sola lista
// y cada uno una vez. Un hallazgo cuenta hasta que se cierra otra revisión sin él; el de un aviso del mapa, también
// hasta que el mapa deja de darlo.

export interface ClosedReview {
  readonly version: number;
  readonly createdAt: string;
  readonly content: ReviewReport;
}

export interface DeliveryProblem {
  readonly ruleId: string | null;
  readonly level: ProblemLevel;
  /** El mensaje del analizador, por si la regla no tiene ficha. En un hallazgo manual, su título. */
  readonly message: string;
  /** Lo que se leía al guardarla. Las entregas antiguas no lo llevan. */
  readonly title?: string;
  readonly why?: string;
  /** Cero en un hallazgo manual: la entrega no lleva su evidencia. */
  readonly placeCount: number;
}

/** De qué revisión salen los hallazgos de una entrega. */
export interface DeliveryLastReview {
  readonly version: number;
  readonly createdAt: string;
  /** Avisos del mapa que no salen porque la revisión los descartó. */
  readonly discardedCount?: number;
  /** Cuáles son, para decir qué cambió desde otra entrega. */
  readonly discarded?: readonly DeliveryProblem[];
  /** Solo en entregas de antes de juntarlo todo en una lista: iban aparte. */
  readonly openCount?: number;
  readonly findings?: { readonly title: string; readonly risk: Risk; readonly why: string }[];
  readonly checked: ReviewCheck[];
}

const LEVEL_OF: Readonly<Record<Risk, ProblemLevel>> = {
  high: "urgent",
  medium: "important",
  low: "improvement",
};
const rank = (level: ProblemLevel) => PROBLEM_LEVELS.indexOf(level);
const worst = (a: ProblemLevel, b: ProblemLevel) => (rank(a) <= rank(b) ? a : b);
const byLevel = (a: DeliveryProblem, b: DeliveryProblem) => rank(a.level) - rank(b.level);

function fromMap({ level, findings }: Problem): DeliveryProblem {
  const { ruleId, message } = findings[0];
  const card = reportCard(ruleId);
  return {
    ruleId: ruleId ?? null,
    level,
    message,
    ...(card && { title: card.title, why: card.why }),
    placeCount: findings.length,
  };
}

/** Si la revisión descartó este aviso. Con más lugares que entonces ya no vale: alguno no lo ha visto nadie. */
function isDiscarded(problem: Problem, discarded: ReviewReport["discarded"]): boolean {
  const id = alertId(problem.key);
  const title = alertTitle(problem);
  const places = placesOf(problem.findings, true).length;
  return discarded.some((item) =>
    // Las revisiones de antes de guardar el id solo llevan el título.
    item.id === undefined
      ? item.title === title
      : item.id === id && places <= (item.placeCount ?? 0),
  );
}

const plain = (text: string) => text.trim().replaceAll(/\s+/g, " ").toLowerCase();

/** Suma los hallazgos manuales. Uno con el título de otro es el mismo problema, con el nivel más grave. */
function withManual(
  problems: readonly DeliveryProblem[],
  findings: ReviewReport["findings"],
): DeliveryProblem[] {
  const byTitle = new Map<string, DeliveryProblem>();
  const others: DeliveryProblem[] = [];
  for (const problem of problems) {
    const title = plain(problem.title ?? problem.message);
    if (byTitle.has(title)) others.push(problem);
    else byTitle.set(title, problem);
  }
  for (const { manual, title, risk, why } of findings) {
    if (!manual) continue;
    const key = plain(title);
    const known = byTitle.get(key);
    const level = LEVEL_OF[risk];
    byTitle.set(
      key,
      known === undefined
        ? { ruleId: null, level, message: title, title, why, placeCount: 0 }
        : { ...known, level: worst(known.level, level) },
    );
  }
  return [...byTitle.values(), ...others];
}

/** Todos, del más al menos grave. */
export function deliveryProblems(
  graph: Graph,
  review: ClosedReview | undefined,
): { problems: DeliveryProblem[]; discarded: DeliveryProblem[] } {
  const found = findProblems(graph.findings);
  if (review === undefined) {
    return { problems: found.map(fromMap).toSorted(byLevel), discarded: [] };
  }
  const { findings, discarded } = review.content;
  const dropped = new Set(found.filter((problem) => isDiscarded(problem, discarded)));
  const kept = found.filter((problem) => !dropped.has(problem));
  const reviewed = new Map(findings.map((finding) => [finding.id, finding]));
  const problems = kept.map((problem) => {
    const base = fromMap(problem);
    const finding = reviewed.get(alertId(problem.key));
    if (finding === undefined) return base;
    // Con las palabras de quien lo revisó. Si lo vio menos grave que el mapa, manda el mapa.
    const { title, why, risk } = finding;
    return Object.assign(base, { title, why, level: worst(base.level, LEVEL_OF[risk]) });
  });
  return {
    problems: withManual(problems, findings).toSorted(byLevel),
    discarded: [...dropped].map(fromMap),
  };
}

export const toLastReview = (
  { version, createdAt, content }: ClosedReview,
  discarded: readonly DeliveryProblem[],
): DeliveryLastReview => ({
  version,
  createdAt,
  discardedCount: discarded.length,
  discarded,
  checked: content.checked,
});
