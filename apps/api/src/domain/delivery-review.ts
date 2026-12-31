import type { Graph } from "@infra-map/graph-schema";
import {
  findProblems,
  type Light,
  PROBLEM_LEVELS,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import { problemsText } from "@infra-map/graph-schema/review";
import {
  type ReviewCheck,
  type ReviewReport,
  type Risk,
  RISKS,
} from "@infra-map/graph-schema/review-report";

import type { DeliveryFacts } from "./delivery.ts";
import { alertId } from "./review.ts";

// Lo que dice una entrega de la última revisión cerrada (ADR-070). Un hallazgo cuenta hasta que se cierra otra
// revisión sin él; el de un aviso del mapa, también hasta que el mapa deja de darlo.

export interface ClosedReview {
  readonly version: number;
  readonly createdAt: string;
  readonly content: ReviewReport;
}

/** Sin la evidencia ni los lugares: una entrega no lleva rutas del código. */
export interface DeliveryLastReview {
  readonly version: number;
  readonly createdAt: string;
  /** Los que siguen sin resolver, también los que ya están entre los problemas del mapa. */
  readonly openCount: number;
  /** Los que el mapa no dice, o que la persona vio más graves que él. */
  readonly findings: { readonly title: string; readonly risk: Risk; readonly why: string }[];
  readonly checked: ReviewCheck[];
}

const LEVEL_OF: Readonly<Record<Risk, ProblemLevel>> = {
  high: "urgent",
  medium: "important",
  low: "improvement",
};
const rank = (level: ProblemLevel) => PROBLEM_LEVELS.indexOf(level);

export function withLastReview(
  facts: DeliveryFacts,
  graph: Graph,
  { version, createdAt, content }: ClosedReview,
): DeliveryFacts {
  const levels = new Map(
    findProblems(graph.findings).map(({ key, level }) => [alertId(key), level]),
  );
  const open = content.findings.filter(({ id, manual }) => manual || levels.has(id));
  const added = open
    .filter(({ id, manual, risk }) => manual || rank(LEVEL_OF[risk]) < rank(levels.get(id)!))
    .toSorted((a, b) => RISKS.indexOf(a.risk) - RISKS.indexOf(b.risk));

  // Un aviso del mapa que subió de nivel ya estaba contado, salvo que fuera una mejora.
  const isNew = ({ id, manual }: (typeof added)[number]) =>
    manual || levels.get(id) === "improvement";
  const urgentCount = facts.report.urgentCount + added.filter(({ risk }) => risk === "high").length;
  const problemCount =
    facts.report.problemCount + added.filter((item) => item.risk !== "low" && isNew(item)).length;
  const light: Light = urgentCount > 0 ? "red" : problemCount > 0 ? "amber" : facts.report.light;

  const topics = new Set(content.checked.map(({ topic }) => topic));
  return {
    ...facts,
    report: { ...facts.report, light, problemCount, urgentCount },
    ...(facts.review && {
      review: {
        ...facts.review,
        summary:
          problemCount > 0
            ? problemsText(problemCount, urgentCount)
            : `${facts.review.summary}${lowText(added.length)}`,
        notReviewed: facts.review.notReviewed.filter((topic) => !topics.has(topic)),
      },
    }),
    lastReview: {
      version,
      createdAt,
      openCount: open.length,
      findings: added.map(({ title, risk, why }) => ({ title, risk, why })),
      checked: content.checked,
    },
  };
}

function lowText(count: number): string {
  if (count === 0) return "";
  return ` La última revisión dejó ${count === 1 ? "1 hallazgo" : `${count} hallazgos`} de riesgo bajo.`;
}
