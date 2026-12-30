import type { Finding, Graph, Node } from "@infra-map/graph-schema";
import {
  findProblems,
  type Light,
  type Problem,
  PROBLEM_LEVELS,
  type ProblemLevel,
  summarizeProblems,
} from "@infra-map/graph-schema/problems";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { type DeliveryReview, deliveryReview } from "@infra-map/graph-schema/review";

import type { CheckState, TaskState } from "../db/schema.ts";
import type { DeliveryChanges } from "./delivery-changes.ts";

// Informe de entrega (ADR-065, C5): lo que dice el mapa de un proyecto, en pequeño. Se congela con la
// entrega, así que no depende de que el mapa siga guardado. No lleva rutas ni fragmentos de código.

// Topes: un mapa enorme no puede hacer un informe enorme. Los totales no se recortan.
export const MAX_PARTS = 60;
const MAX_TECH = 8;
const MAX_DEPLOYMENT = 20;
export const MAX_PROBLEMS = 100;

export interface DeliveryPart {
  readonly id: string;
  readonly name: string;
  readonly kind: Node["kind"];
  readonly tech: string[];
  /** Para qué sirve, si alguien lo escribió en el mapa. Las entregas antiguas no lo llevan. */
  readonly description?: string;
}

export interface DeliveryFacts {
  /** El repositorio de GitHub y el commit del mapa, si se conocen. */
  readonly repository: string | null;
  readonly commitSha: string | null;
  readonly analyzedAt: string;
  /** Con qué versión del analizador se hizo el mapa. Las entregas antiguas no la llevan. */
  readonly analyzerVersion?: string;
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
      /** El texto de su ficha al guardarla, si tiene. Las entregas antiguas no lo llevan. */
      readonly title?: string;
      readonly why?: string;
      readonly placeCount: number;
    }[];
  };
  readonly parts: DeliveryPart[];
  readonly partCount: number;
  /** Nubes y servicios de terceros: cuentas que hay que traspasar. */
  readonly services: DeliveryPart[];
  /** Las del mapa o, si no dibuja ninguna, las que usa el código. */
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
  /** Lo que dice de la revisión, con los textos de ese día. Las entregas antiguas no lo llevan. */
  readonly review?: DeliveryReview;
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
  /** El que escribe la persona: el del proyecto suele ser el del repositorio. */
  readonly projectName: string;
  readonly facts: DeliveryFacts;
  readonly texts: DeliveryTexts;
  /** Las elegidas, solo con su título: el texto puede llevar notas del equipo. */
  readonly tasks: { readonly title: string; readonly state: TaskState }[];
  /** Respecto a otra entrega, si se eligió una. */
  readonly changes?: DeliveryChanges;
}

/** Lo que pone el analizador en un servicio de docker-compose: no dice para qué sirve. */
const isPorts = (description: string) => description.startsWith("Puertos: ");

function toPart({ id, name, kind, tech = [], description }: Node): DeliveryPart {
  return {
    id,
    name,
    kind,
    tech: tech.slice(0, MAX_TECH).map((item) => item.name),
    ...(description === undefined || isPorts(description) ? {} : { description }),
  };
}

/** Bases de datos del catálogo de tecnologías: el código las usa, pero el mapa no siempre las dibuja. */
const DATABASE_TECH: ReadonlySet<string> = new Set([
  "Apache Cassandra",
  "Apache CouchDB",
  "ClickHouse",
  "CockroachDB",
  "Couchbase",
  "MariaDB",
  "MongoDB",
  "MS SQL",
  "Mysql",
  "Neo4j",
  "NeonDB",
  "Percona",
  "PlanetScale",
  "Postgres",
  "Redis",
  "SQLite",
  "SurrealDB",
  "TiDB",
  "TimescaleDB",
  "Turso",
  "Valkey",
]);

/** Dónde se guardan los datos: las bases de datos del mapa o, si no hay, las que usa el código. */
export function databasesOf(graph: Graph): DeliveryPart[] {
  const drawn = graph.nodes.filter((node) => node.level <= 2 && node.kind === "database");
  if (drawn.length > 0) return drawn.map(toPart);
  const names = graph.nodes.flatMap(({ tech = [] }) => tech.map((item) => item.name));
  return [...new Set(names)]
    .filter((name) => DATABASE_TECH.has(name))
    .toSorted()
    .map((name) => ({ id: `tech:${name}`, name, kind: "database", tech: [] }));
}

type DeliveryProblem = DeliveryFacts["report"]["problems"][number];

function toProblem({ level, findings }: Problem): DeliveryProblem {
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

function problemsOf(graph: Graph): DeliveryProblem[] {
  return findProblems(graph.findings)
    .toSorted((a, b) => PROBLEM_LEVELS.indexOf(a.level) - PROBLEM_LEVELS.indexOf(b.level))
    .slice(0, MAX_PROBLEMS)
    .map(toProblem);
}

/** Las huellas (`footprints/…`) dicen de dónde salió un servicio, y ya están en `services`. */
const isDeployment = ({ lens, severity, ruleId }: Finding) =>
  lens === "deployment" && severity === "ok" && ruleId?.startsWith("footprints/") !== true;

export function coverageOf({ coverage }: Graph): DeliveryFacts["coverage"] {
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
  const { light, problemCount, urgentCount, improvementCount, scriptCount } = summarizeProblems(
    findProblems(graph.findings),
    graph.coverage,
  );
  const coverage = coverageOf(graph);
  const parts = graph.nodes.filter((node) => node.level === 2 && node.kind !== "database");
  const messages = graph.findings.filter(isDeployment).map((finding) => finding.message);
  return {
    repository: known.repository,
    commitSha: known.commitSha ?? graph.analysis.sources[0]?.commit ?? null,
    analyzedAt: graph.analysis.generatedAt,
    analyzerVersion: graph.analysis.generator.version,
    report: { light, problemCount, urgentCount, problems: problemsOf(graph) },
    parts: parts.slice(0, MAX_PARTS).map(toPart),
    partCount: parts.length,
    services: servicesOf(graph).slice(0, MAX_PARTS).map(toPart),
    databases: databasesOf(graph).slice(0, MAX_PARTS),
    tableCount: graph.nodes.filter((node) => node.kind === "table").length,
    deployment: [...new Set(messages)].slice(0, MAX_DEPLOYMENT),
    coverage,
    review: deliveryReview({
      light,
      problemCount,
      urgentCount,
      improvementCount,
      coverage: coverage === null ? undefined : { ...coverage, scriptCount },
    }),
    checks: known.checks,
  };
}
