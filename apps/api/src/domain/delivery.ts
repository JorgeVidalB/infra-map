import type { Finding, Graph, Node } from "@infra-map/graph-schema";
import {
  findProblems,
  type Light,
  PROBLEM_LEVELS,
  type ProblemLevel,
  summarizeProblems,
} from "@infra-map/graph-schema/problems";

import type { CheckState, TaskState } from "../db/schema.ts";

// Informe de entrega (ADR-065, C5): lo que dice el mapa de un proyecto, en pequeño. Se congela con la
// entrega, así que no depende de que el mapa siga guardado. No lleva rutas ni fragmentos de código.

// Topes: un mapa enorme no puede hacer un informe enorme. Los totales no se recortan.
const MAX_PARTS = 60;
const MAX_TECH = 8;
const MAX_DEPLOYMENT = 20;
const MAX_PROBLEMS = 100;

export interface DeliveryPart {
  readonly id: string;
  readonly name: string;
  readonly kind: Node["kind"];
  readonly tech: string[];
}

export interface DeliveryFacts {
  /** El repositorio de GitHub y el commit del mapa, si se conocen. */
  readonly repository: string | null;
  readonly commitSha: string | null;
  readonly analyzedAt: string;
  readonly report: {
    readonly light: Light;
    readonly problemCount: number;
    readonly urgentCount: number;
    /** Del más al menos grave. */
    readonly problems: {
      readonly ruleId: string | null;
      readonly level: ProblemLevel;
      /** El mensaje del analizador, por si la regla no tiene ficha. */
      readonly message: string;
      readonly placeCount: number;
    }[];
  };
  readonly parts: DeliveryPart[];
  readonly partCount: number;
  /** Nubes y servicios de terceros: cuentas que hay que traspasar. */
  readonly services: DeliveryPart[];
  readonly databases: DeliveryPart[];
  readonly tableCount: number;
  /** Cómo se construye y se publica, según los archivos del repositorio. */
  readonly deployment: string[];
  readonly coverage: {
    readonly complete: boolean;
    /** Lenguajes que no se leyeron del todo. */
    readonly languages: string[];
    /** Archivos que no se entendieron. */
    readonly fileCount: number;
  } | null;
  readonly checks: { readonly name: string; readonly state: CheckState }[];
}

/** Lo que escribe la persona. */
export interface DeliveryTexts {
  readonly intro: string;
  readonly sites: string[];
  readonly support: string;
  readonly warranty: string;
  /** Por qué se entrega con problemas urgentes (C8). Vacío si no hay. */
  readonly urgentReason: string;
}

export interface DeliveryContent {
  readonly projectName: string;
  readonly facts: DeliveryFacts;
  readonly texts: DeliveryTexts;
  /** Las elegidas, solo con su título: el texto puede llevar notas del equipo. */
  readonly tasks: { readonly title: string; readonly state: TaskState }[];
}

function toPart({ id, name, kind, tech = [] }: Node): DeliveryPart {
  return { id, name, kind, tech: tech.slice(0, MAX_TECH).map((item) => item.name) };
}

function problemsOf(graph: Graph): DeliveryFacts["report"]["problems"] {
  return findProblems(graph.findings)
    .toSorted((a, b) => PROBLEM_LEVELS.indexOf(a.level) - PROBLEM_LEVELS.indexOf(b.level))
    .slice(0, MAX_PROBLEMS)
    .map(({ level, findings }) => ({
      ruleId: findings[0].ruleId ?? null,
      level,
      message: findings[0].message,
      placeCount: findings.length,
    }));
}

/** Las huellas (`footprints/…`) dicen de dónde salió un servicio, y ya están en `services`. */
const isDeployment = ({ lens, severity, ruleId }: Finding) =>
  lens === "deployment" && severity === "ok" && ruleId?.startsWith("footprints/") !== true;

function coverageOf({ coverage }: Graph): DeliveryFacts["coverage"] {
  if (coverage === undefined) return null;
  return {
    complete: coverage.complete,
    languages: coverage.languages
      .filter((language) => language.status !== "analyzed")
      .map((language) => language.name),
    fileCount: coverage.gaps.reduce((total, gap) => total + gap.files, 0),
  };
}

/** Nubes y servicios de terceros: tienen una cuenta a nombre de alguien. */
export const servicesOf = (graph: Graph): Node[] =>
  graph.nodes.filter(
    (node) => node.level === 1 && (node.kind === "cloud" || node.kind === "external"),
  );

export function deliveryFacts(
  graph: Graph,
  known: Pick<DeliveryFacts, "repository" | "commitSha" | "checks">,
): DeliveryFacts {
  const { light, problemCount, urgentCount } = summarizeProblems(
    findProblems(graph.findings),
    graph.coverage,
  );
  const parts = graph.nodes.filter((node) => node.level === 2 && node.kind !== "database");
  const messages = graph.findings.filter(isDeployment).map((finding) => finding.message);
  return {
    repository: known.repository,
    commitSha: known.commitSha ?? graph.analysis.sources[0]?.commit ?? null,
    analyzedAt: graph.analysis.generatedAt,
    report: { light, problemCount, urgentCount, problems: problemsOf(graph) },
    parts: parts.slice(0, MAX_PARTS).map(toPart),
    partCount: parts.length,
    services: servicesOf(graph).slice(0, MAX_PARTS).map(toPart),
    databases: graph.nodes
      .filter((node) => node.level <= 2 && node.kind === "database")
      .slice(0, MAX_PARTS)
      .map(toPart),
    tableCount: graph.nodes.filter((node) => node.kind === "table").length,
    deployment: [...new Set(messages)].slice(0, MAX_DEPLOYMENT),
    coverage: coverageOf(graph),
    checks: known.checks,
  };
}
