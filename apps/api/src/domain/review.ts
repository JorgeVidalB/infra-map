import { createHash } from "node:crypto";

import type { Finding, Graph } from "@infra-map/graph-schema";
import {
  findProblems,
  type Problem,
  PROBLEM_LEVELS,
  summarizeProblems,
} from "@infra-map/graph-schema/problems";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { deliveryReview } from "@infra-map/graph-schema/review";
import {
  MAX_REVIEW_ALERTS,
  MAX_REVIEW_PLACES,
  REVIEW_LINE_MAX,
  REVIEW_TEXT_MAX,
  type ReviewAlert,
  type ReviewMap,
  type ReviewPlace,
} from "@infra-map/graph-schema/review-report";

import { coverageOf, type DeliveryFacts } from "./delivery.ts";

// Lo que dice el mapa en un informe de revisión (ADR-068). A diferencia de una entrega, lleva el archivo y la
// línea de cada aviso: es la evidencia. Nunca el código ni el valor de una clave.

/** Un mensaje sin ficha, listo para un campo de una línea. */
const oneLine = (text: string) =>
  text
    .replaceAll(/[\p{C}\s]+/gu, " ")
    .trim()
    .slice(0, REVIEW_LINE_MAX);

function placesOf(findings: readonly Finding[], hasManyRepos: boolean): ReviewPlace[] {
  const places = new Map<string, ReviewPlace>();
  for (const { location } of findings) {
    if (location === undefined) continue;
    const { repo, path, line } = location;
    places.set(JSON.stringify([repo, path, line ?? null]), {
      ...(hasManyRepos ? { repo } : {}),
      path,
      ...(line === undefined ? {} : { line }),
    });
  }
  return [...places.values()];
}

/** El id de un aviso en una revisión. La clave de un problema puede llevar un mensaje entero. */
export const alertId = (key: string): string => createHash("sha256").update(key).digest("hex");

function toAlert({ key, level, findings }: Problem, hasManyRepos: boolean): ReviewAlert {
  const { ruleId, message } = findings[0];
  const card = reportCard(ruleId);
  const places = placesOf(findings, hasManyRepos);
  return {
    id: alertId(key),
    level,
    title: oneLine(card?.title ?? message),
    why: card?.why ?? "",
    todo: (card?.steps ?? []).join("\n").slice(0, REVIEW_TEXT_MAX),
    places: places.slice(0, MAX_REVIEW_PLACES),
    placeCount: places.length,
  };
}

export function reviewMap(
  graph: Graph,
  known: Pick<DeliveryFacts, "repository" | "commitSha">,
): ReviewMap {
  const problems = findProblems(graph.findings).toSorted(
    (a, b) => PROBLEM_LEVELS.indexOf(a.level) - PROBLEM_LEVELS.indexOf(b.level),
  );
  const { pending, scriptCount, ...counts } = summarizeProblems(
    problems,
    graph.coverage,
    graph.analysis.rules,
  );
  const coverage = coverageOf(graph);
  const { looksFor, looksForNote, notReviewed, notReviewedNote, unanalyzed } = deliveryReview({
    ...counts,
    rules: graph.analysis.rules,
    coverage: coverage === null ? undefined : { ...coverage, scriptCount },
  });
  const { sources, generatedAt, generator } = graph.analysis;
  return {
    repository: known.repository,
    commitSha: known.commitSha ?? sources[0]?.commit ?? null,
    analyzedAt: generatedAt,
    analyzerVersion: generator.version,
    alerts: problems
      .slice(0, MAX_REVIEW_ALERTS)
      .map((problem) => toAlert(problem, sources.length > 1)),
    omittedCount: Math.max(0, problems.length - MAX_REVIEW_ALERTS),
    pending,
    scriptCount,
    languages: coverage?.languages ?? [],
    looksFor,
    looksForNote,
    notReviewed,
    notReviewedNote,
    unanalyzed,
  };
}
