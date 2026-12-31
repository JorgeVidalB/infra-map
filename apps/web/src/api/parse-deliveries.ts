/** Las entregas de un proyecto (ADR-065), con las mismas reglas que `parse.ts`. */
import { NODE_KINDS, type NodeKind } from "@infra-map/graph-schema/constants";
import {
  LIGHTS,
  PROBLEM_LEVELS,
  type Light,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import type { DeliveryReview } from "@infra-map/graph-schema/review";
import { RISKS, type ReviewCheck, type Risk } from "@infra-map/graph-schema/review-report";
import { isUuid } from "./ids.ts";
import {
  COMMIT,
  CHECK_STATES,
  date,
  isCount,
  isRecord,
  longText,
  parseItems,
  parseList,
  TASK_STATES,
  text,
  type Check,
  type TaskState,
} from "./parse.ts";

export interface Delivery {
  id: string;
  version: number;
  createdAt: Date;
  /** Quién la hizo, si se sabe. */
  author: string | undefined;
}

export interface DeliveryPart {
  id: string;
  name: string;
  kind: NodeKind;
  tech: string[];
  /** Para qué sirve, si alguien lo escribió en el mapa. */
  description: string | undefined;
}

export interface DeliveryProblem {
  ruleId: string | undefined;
  level: ProblemLevel;
  message: string;
  /** Los de su ficha el día en que se guardó. Las entregas antiguas no los llevan. */
  title: string | undefined;
  why: string | undefined;
  placeCount: number;
}

/** Lo que dice el mapa. */
export interface DeliveryFacts {
  repository: string | undefined;
  commitSha: string | undefined;
  analyzedAt: Date;
  report: {
    light: Light;
    problemCount: number;
    urgentCount: number;
    /** Las entregas antiguas no lo llevan. */
    improvementCount: number | undefined;
    problems: DeliveryProblem[];
  };
  parts: DeliveryPart[];
  partCount: number;
  services: DeliveryPart[];
  databases: DeliveryPart[];
  /** Cuáles son, sin repetir. Las entregas antiguas no lo llevan. */
  storedIn: string[] | undefined;
  tableCount: number;
  deployment: string[];
  /** Sin él, el mapa no dice qué partes se revisaron. */
  coverage: { complete: boolean; languages: string[]; fileCount: number } | undefined;
  /** Los textos del día en que se guardó. Las entregas antiguas no los llevan. */
  review: DeliveryReview | undefined;
  /** La última revisión cerrada ese día. */
  lastReview: DeliveryLastReview | undefined;
  checks: Pick<Check, "name" | "state">[];
}

export interface DeliveryLastReview {
  version: number;
  createdAt: Date;
  /** Avisos del mapa que no salen porque la revisión los descartó. */
  discardedCount: number;
  /** Solo en entregas de antes de juntarlo todo en una lista: los hallazgos iban aparte. */
  openCount: number;
  findings: { title: string; risk: Risk; why: string }[];
  checked: ReviewCheck[];
}

/** Lo que escribe la persona. */
export interface DeliveryTexts {
  intro: string;
  sites: string[];
  support: string;
  warranty: string;
  urgentReason: string;
}

export interface DeliveryContent {
  projectName: string;
  facts: DeliveryFacts;
  texts: DeliveryTexts;
  tasks: { title: string; state: TaskState }[];
  /** Respecto a otra entrega, si se eligió una. */
  changes?: DeliveryChanges | undefined;
}

export interface PartChanges {
  added: string[];
  removed: string[];
  renamed: { from: string; to: string }[];
}

type ProblemName = Omit<DeliveryProblem, "placeCount" | "why">;

/** Qué cambió desde otra entrega. */
export interface DeliveryChanges {
  version: number;
  createdAt: Date;
  parts: PartChanges;
  services: PartChanges;
  databases: PartChanges;
  problems: {
    added: ProblemName[];
    gone: ProblemName[];
    /** Los descartó la última revisión. Las entregas antiguas no lo llevan. */
    discarded: ProblemName[];
    /** Siguen, en más o en menos lugares. */
    moved: (ProblemName & { from: number; to: number })[];
  };
  /** Los títulos de las tareas que ya estaban hechas entonces. */
  doneBefore: string[];
  /** Sin valor si no se sabe. */
  sameAnalyzer: boolean | undefined;
  /** Se pudo comparar todo. */
  complete: boolean;
}

export interface DeliveryPreview {
  analysisId: string;
  facts: DeliveryFacts;
  /** Qué cambió desde cada entrega guardada, de la última a la primera. */
  comparisons: { id: string; changes: DeliveryChanges }[];
}

export interface NewDelivery {
  analysisId: string;
  /** El nombre que leerá el cliente. */
  projectName: string;
  texts: DeliveryTexts;
  taskIds: string[];
  /** La entrega con la que se compara. */
  sinceId?: string | undefined;
}

export const DELIVERY_NAME_MAX = 100;
export const DELIVERY_TEXT_MAX = 3000;
export const MAX_DELIVERY_SITES = 10;
export const MAX_DELIVERY_TASKS = 100;
// En unidades UTF-16, y con margen: los nombres y mensajes salen del mapa.
const LINE_MAX = 4000;

const line = (value: unknown) => longText(value, LINE_MAX) || undefined;

function lines(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > 500) return undefined;
  const items = value.map(line);
  return items.every((item) => item !== undefined) ? items : undefined;
}

export function parseDelivery(data: unknown): Delivery | undefined {
  if (!isRecord(data)) return undefined;
  const { id, version } = data;
  const createdAt = date(data.createdAt);
  return isUuid(id) && isCount(version) && createdAt
    ? { id, version, createdAt, author: text(data.author) }
    : undefined;
}

export const parseDeliveries = parseItems(parseDelivery);

function parsePart(item: Record<string, unknown>): DeliveryPart | undefined {
  const id = line(item.id);
  const name = line(item.name);
  const kind = NODE_KINDS.find((value) => value === item.kind);
  const tech = lines(item.tech);
  return id && name && kind && tech
    ? { id, name, kind, tech, description: line(item.description) }
    : undefined;
}

function parseProblem(item: Record<string, unknown>): ProblemName | undefined {
  const level = PROBLEM_LEVELS.find((value) => value === item.level);
  const message = line(item.message);
  return level && message
    ? { ruleId: line(item.ruleId), level, message, title: line(item.title) }
    : undefined;
}

function parsePartChanges(data: unknown): PartChanges | undefined {
  if (!isRecord(data)) return undefined;
  const added = lines(data.added);
  const removed = lines(data.removed);
  const renamed = parseList(data.renamed, (item) => {
    const from = line(item.from);
    const to = line(item.to);
    return from && to ? { from, to } : undefined;
  });
  return added && removed && renamed ? { added, removed, renamed } : undefined;
}

function parseChanges(data: unknown): DeliveryChanges | undefined {
  if (!isRecord(data) || !isRecord(data.problems)) return undefined;
  const { version, sameAnalyzer, complete } = data;
  const createdAt = date(data.createdAt);
  const parts = parsePartChanges(data.parts);
  const services = parsePartChanges(data.services);
  const databases = parsePartChanges(data.databases);
  const added = parseList(data.problems.added, parseProblem);
  const gone = parseList(data.problems.gone, parseProblem);
  const discarded = parseList(data.problems.discarded ?? [], parseProblem);
  const moved = parseList(data.problems.moved, (item) => {
    const problem = parseProblem(item);
    const { from, to } = item;
    return problem && isCount(from) && isCount(to) ? { ...problem, from, to } : undefined;
  });
  const doneBefore = lines(data.doneBefore);
  if (!isCount(version) || !createdAt || typeof complete !== "boolean") return undefined;
  if (!parts || !services || !databases || !added || !gone || !discarded || !moved || !doneBefore) {
    return undefined;
  }
  return {
    version,
    createdAt,
    parts,
    services,
    databases,
    problems: { added, gone, discarded, moved },
    doneBefore,
    sameAnalyzer: typeof sameAnalyzer === "boolean" ? sameAnalyzer : undefined,
    complete,
  };
}

function parseReport(data: unknown): DeliveryFacts["report"] | undefined {
  if (!isRecord(data)) return undefined;
  const { problemCount, urgentCount, improvementCount } = data;
  const light = LIGHTS.find((value) => value === data.light);
  const problems = parseList(data.problems, (item): DeliveryProblem | undefined => {
    const problem = parseProblem(item);
    const { placeCount } = item;
    return problem && isCount(placeCount)
      ? { ...problem, why: line(item.why), placeCount }
      : undefined;
  });
  return light && isCount(problemCount) && isCount(urgentCount) && problems
    ? {
        light,
        problemCount,
        urgentCount,
        improvementCount: isCount(improvementCount) ? improvementCount : undefined,
        problems,
      }
    : undefined;
}

function parseReview(data: unknown): DeliveryReview | undefined {
  if (!isRecord(data)) return undefined;
  const summary = line(data.summary);
  const looksFor = lines(data.looksFor);
  const looksForNote = line(data.looksForNote);
  const notReviewed = lines(data.notReviewed);
  const notReviewedNote = line(data.notReviewedNote);
  const unanalyzed = lines(data.unanalyzed);
  if (!summary || !looksFor || !looksForNote) return undefined;
  if (!notReviewed || !notReviewedNote || !unanalyzed) return undefined;
  return { summary, looksFor, looksForNote, notReviewed, notReviewedNote, unanalyzed };
}

function parseLastReview(data: unknown): DeliveryLastReview | undefined {
  if (!isRecord(data)) return undefined;
  const { version, openCount = 0, discardedCount = 0 } = data;
  const createdAt = date(data.createdAt);
  const findings = parseList(data.findings ?? [], (item) => {
    const title = line(item.title);
    const why = line(item.why);
    const risk = RISKS.find((value) => value === item.risk);
    return title && why && risk ? { title, risk, why } : undefined;
  });
  const checked = parseList(data.checked, (item) => {
    const topic = line(item.topic);
    const how = line(item.how);
    return topic && how ? { topic, how } : undefined;
  });
  if (!isCount(version) || !createdAt || !isCount(openCount) || !isCount(discardedCount))
    return undefined;
  return (
    findings && checked && { version, createdAt, discardedCount, openCount, findings, checked }
  );
}

function parseFacts(data: unknown): DeliveryFacts | undefined {
  if (!isRecord(data)) return undefined;
  const { partCount, tableCount } = data;
  const analyzedAt = date(data.analyzedAt);
  const report = parseReport(data.report);
  const parts = parseList(data.parts, parsePart);
  const services = parseList(data.services, parsePart);
  const databases = parseList(data.databases, parsePart);
  const deployment = lines(data.deployment);
  const checks = parseList(data.checks, (item) => {
    const name = line(item.name);
    const state = CHECK_STATES.find((value) => value === item.state);
    return name && state ? { name, state } : undefined;
  });
  if (!analyzedAt || !report || !isCount(partCount) || !isCount(tableCount)) return undefined;
  if (!parts || !services || !databases || !deployment || !checks) return undefined;
  const review = parseReview(data.review);
  if (data.review !== undefined && !review) return undefined;
  const lastReview = parseLastReview(data.lastReview);
  if (data.lastReview !== undefined && !lastReview) return undefined;
  const commit = text(data.commitSha);
  const facts = {
    repository: text(data.repository),
    commitSha: commit !== undefined && COMMIT.test(commit) ? commit : undefined,
    analyzedAt,
    report,
    parts,
    partCount,
    services,
    databases,
    storedIn: lines(data.storedIn),
    tableCount,
    deployment,
    review,
    lastReview,
    checks,
  };
  if (data.coverage === null) return { ...facts, coverage: undefined };
  if (!isRecord(data.coverage)) return undefined;
  const { complete, fileCount } = data.coverage;
  const languages = lines(data.coverage.languages);
  return typeof complete === "boolean" && isCount(fileCount) && languages
    ? { ...facts, coverage: { complete, fileCount, languages } }
    : undefined;
}

function parseTexts(data: unknown): DeliveryTexts | undefined {
  if (!isRecord(data)) return undefined;
  const max = 2 * DELIVERY_TEXT_MAX;
  const intro = longText(data.intro, max);
  const support = longText(data.support, max);
  const warranty = longText(data.warranty, max);
  const urgentReason = longText(data.urgentReason, max);
  const sites = lines(data.sites);
  if (intro === undefined || support === undefined || warranty === undefined) return undefined;
  return urgentReason === undefined || !sites
    ? undefined
    : { intro, sites, support, warranty, urgentReason };
}

export function parsePreview(data: unknown): DeliveryPreview | undefined {
  if (!isRecord(data) || !isUuid(data.analysisId)) return undefined;
  const facts = parseFacts(data.facts);
  const comparisons = parseList(data.comparisons, (item) => {
    const changes = parseChanges(item.changes);
    return isUuid(item.id) && changes ? { id: item.id, changes } : undefined;
  });
  return facts && comparisons && { analysisId: data.analysisId, facts, comparisons };
}

export function parseFullDelivery(
  data: unknown,
): (Delivery & { content: DeliveryContent }) | undefined {
  const delivery = parseDelivery(data);
  if (!delivery || !isRecord(data) || !isRecord(data.content)) return undefined;
  const projectName = line(data.content.projectName);
  const facts = parseFacts(data.content.facts);
  const texts = parseTexts(data.content.texts);
  const tasks = parseList(data.content.tasks, (item) => {
    const title = line(item.title);
    const state = TASK_STATES.find((value) => value === item.state);
    return title && state ? { title, state } : undefined;
  });
  if (!projectName || !facts || !texts || !tasks) return undefined;
  const content = { projectName, facts, texts, tasks };
  if (data.content.changes === undefined) return { ...delivery, content };
  const changes = parseChanges(data.content.changes);
  return changes && { ...delivery, content: { ...content, changes } };
}
