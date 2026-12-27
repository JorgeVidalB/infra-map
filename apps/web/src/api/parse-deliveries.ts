/** Las entregas de un proyecto (ADR-065), con las mismas reglas que `parse.ts`. */
import { NODE_KINDS, type NodeKind } from "@infra-map/graph-schema/constants";
import {
  LIGHTS,
  PROBLEM_LEVELS,
  type Light,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import { isUuid } from "./ids.ts";
import {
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
    problems: DeliveryProblem[];
  };
  parts: DeliveryPart[];
  partCount: number;
  services: DeliveryPart[];
  databases: DeliveryPart[];
  tableCount: number;
  deployment: string[];
  /** Sin él, el mapa no dice qué partes se revisaron. */
  coverage: { complete: boolean; languages: string[]; fileCount: number } | undefined;
  checks: Pick<Check, "name" | "state">[];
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
}

export interface NewDelivery {
  analysisId: string;
  /** El nombre que leerá el cliente. */
  projectName: string;
  texts: DeliveryTexts;
  taskIds: string[];
}

export const DELIVERY_NAME_MAX = 100;
export const DELIVERY_TEXT_MAX = 3000;
export const MAX_DELIVERY_SITES = 10;
export const MAX_DELIVERY_TASKS = 100;
// En unidades UTF-16, y con margen: los nombres y mensajes salen del mapa.
const LINE_MAX = 4000;
const COMMIT = /^[0-9a-f]{7,64}$/;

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

function parseReport(data: unknown): DeliveryFacts["report"] | undefined {
  if (!isRecord(data)) return undefined;
  const { problemCount, urgentCount } = data;
  const light = LIGHTS.find((value) => value === data.light);
  const problems = parseList(data.problems, (item): DeliveryProblem | undefined => {
    const level = PROBLEM_LEVELS.find((value) => value === item.level);
    const message = line(item.message);
    const { placeCount } = item;
    return level && message && isCount(placeCount)
      ? { ruleId: line(item.ruleId), level, message, placeCount }
      : undefined;
  });
  return light && isCount(problemCount) && isCount(urgentCount) && problems
    ? { light, problemCount, urgentCount, problems }
    : undefined;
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
    tableCount,
    deployment,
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

export function parsePreview(
  data: unknown,
): { analysisId: string; facts: DeliveryFacts } | undefined {
  if (!isRecord(data) || !isUuid(data.analysisId)) return undefined;
  const facts = parseFacts(data.facts);
  return facts && { analysisId: data.analysisId, facts };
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
  return projectName && facts && texts && tasks
    ? { ...delivery, content: { projectName, facts, texts, tasks } }
    : undefined;
}
