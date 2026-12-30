/** Los informes de revisión de un proyecto (ADR-068), con las mismas reglas que `parse.ts`. */
import {
  LIGHTS,
  PENDING,
  PROBLEM_LEVELS,
  type Light,
  type Pending,
  type ProblemLevel,
} from "@infra-map/graph-schema/problems";
import {
  EFFORTS,
  REVIEW_PRIORITIES,
  REVIEW_TEXT_MAX,
  RISKS,
  type ReportedFinding,
  type ReviewAlert,
  type ReviewCheck,
  type ReviewDraft,
  type ReviewFinding,
  type ReviewMap,
  type ReviewPlace,
  type ReviewReport,
} from "@infra-map/graph-schema/review-report";
import { isUuid } from "./ids.ts";
import { COMMIT, date, isCount, isRecord, longText, parseItems, parseList, text } from "./parse.ts";

export interface Review {
  id: string;
  version: number;
  createdAt: Date;
  /** Quién lo cerró, si se sabe. */
  author: string | undefined;
}

export interface SavedDraft {
  revision: number;
  updatedAt: Date;
}

export interface ReviewWork {
  analysisId: string;
  map: ReviewMap;
  /** Sin él, no hay nada guardado. */
  draft: (SavedDraft & { content: ReviewDraft }) | undefined;
}

// En unidades UTF-16, y con margen: los textos del mapa son más largos.
const MAX = 2 * REVIEW_TEXT_MAX;

/** Un texto que puede estar vacío. */
const free = (value: unknown) => longText(value, MAX);
const line = (value: unknown) => free(value) || undefined;

function lines(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > 500) return undefined;
  const items = value.map(line);
  return items.every((item) => item !== undefined) ? items : undefined;
}

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  values.find((item) => item === value);

export function parseReview(data: unknown): Review | undefined {
  if (!isRecord(data)) return undefined;
  const { id, version } = data;
  const createdAt = date(data.createdAt);
  return isUuid(id) && isCount(version) && createdAt
    ? { id, version, createdAt, author: text(data.author) }
    : undefined;
}

export const parseReviews = parseItems(parseReview);

export function parseSavedDraft(data: unknown): SavedDraft | undefined {
  if (!isRecord(data)) return undefined;
  const { revision } = data;
  const updatedAt = date(data.updatedAt);
  return isCount(revision) && updatedAt ? { revision, updatedAt } : undefined;
}

function parsePlace(item: Record<string, unknown>): ReviewPlace | undefined {
  const path = line(item.path);
  const repo = line(item.repo);
  return path
    ? { path, ...(repo ? { repo } : {}), ...(isCount(item.line) ? { line: item.line } : {}) }
    : undefined;
}

function parseAlert(item: Record<string, unknown>): ReviewAlert | undefined {
  const { placeCount } = item;
  const id = line(item.id);
  const level: ProblemLevel | undefined = oneOf(PROBLEM_LEVELS, item.level);
  const title = free(item.title);
  const why = free(item.why);
  const todo = free(item.todo);
  const places = parseList(item.places, parsePlace);
  if (!id || !level || !places || !isCount(placeCount)) return undefined;
  if (title === undefined || why === undefined || todo === undefined) return undefined;
  return { id, level, title, why, todo, places, placeCount };
}

/** Lo que tienen igual un hallazgo del borrador y uno del informe. */
function parseFound(item: Record<string, unknown>) {
  const { manual } = item;
  const id = line(item.id);
  const title = free(item.title);
  const why = free(item.why);
  const evidence = free(item.evidence);
  const todo = free(item.todo);
  const risk = oneOf(RISKS, item.risk);
  const priority = oneOf(REVIEW_PRIORITIES, item.priority);
  const effort = item.effort === null ? null : oneOf(EFFORTS, item.effort);
  if (!id || typeof manual !== "boolean" || !risk || !priority) return undefined;
  if (title === undefined || why === undefined || evidence === undefined) return undefined;
  if (todo === undefined || effort === undefined) return undefined;
  return { id, manual, title, risk, why, evidence, todo, effort, priority };
}

function parseFinding(item: Record<string, unknown>): ReviewFinding | undefined {
  const found = parseFound(item);
  const { discarded } = item;
  const discardReason = free(item.discardReason);
  return found && typeof discarded === "boolean" && discardReason !== undefined
    ? { ...found, discarded, discardReason }
    : undefined;
}

function parseReported(item: Record<string, unknown>): ReportedFinding | undefined {
  const found = parseFound(item);
  const { placeCount } = item;
  const places = parseList(item.places, parsePlace);
  return found && places && isCount(placeCount) ? { ...found, places, placeCount } : undefined;
}

function parseCheck(item: Record<string, unknown>): ReviewCheck | undefined {
  const topic = line(item.topic);
  const how = free(item.how);
  return topic && how !== undefined ? { topic, how } : undefined;
}

/** Lo que el informe toma del mapa sin cambiarlo. */
function parseFacts(data: Record<string, unknown>) {
  const { omittedCount } = data;
  const analyzedAt = date(data.analyzedAt);
  const languages = lines(data.languages);
  const looksFor = lines(data.looksFor);
  const looksForNote = line(data.looksForNote);
  const notReviewed = lines(data.notReviewed);
  const notReviewedNote = line(data.notReviewedNote);
  const unanalyzed = lines(data.unanalyzed);
  if (!analyzedAt || !isCount(omittedCount) || !languages || !unanalyzed) return undefined;
  if (!looksFor || !looksForNote || !notReviewed || !notReviewedNote) return undefined;
  const commit = text(data.commitSha);
  return {
    repository: text(data.repository) ?? null,
    commitSha: commit !== undefined && COMMIT.test(commit) ? commit : null,
    analyzedAt: analyzedAt.toISOString(),
    omittedCount,
    languages,
    looksFor,
    looksForNote,
    notReviewed,
    notReviewedNote,
    unanalyzed,
  };
}

function parseMap(data: unknown): ReviewMap | undefined {
  if (!isRecord(data)) return undefined;
  const { scriptCount } = data;
  const facts = parseFacts(data);
  const analyzerVersion = line(data.analyzerVersion);
  const alerts = parseList(data.alerts, parseAlert);
  const pending: Pending | undefined = oneOf(PENDING, data.pending);
  return facts && analyzerVersion && alerts && pending && isCount(scriptCount)
    ? { ...facts, analyzerVersion, alerts, pending, scriptCount }
    : undefined;
}

function parseDraft(data: unknown): ReviewDraft | undefined {
  if (!isRecord(data)) return undefined;
  const projectName = free(data.projectName);
  const conclusion = free(data.conclusion);
  const findings = parseList(data.findings, parseFinding);
  const checked = parseList(data.checked, parseCheck);
  if (projectName === undefined || conclusion === undefined) return undefined;
  return findings && checked && { projectName, conclusion, findings, checked };
}

export function parseReviewWork(data: unknown): ReviewWork | undefined {
  if (!isRecord(data) || !isUuid(data.analysisId)) return undefined;
  const { analysisId } = data;
  const map = parseMap(data.map);
  if (!map) return undefined;
  if (data.draft === null) return { analysisId, map, draft: undefined };
  const saved = parseSavedDraft(data.draft);
  const content = isRecord(data.draft) ? parseDraft(data.draft.content) : undefined;
  return saved && content && { analysisId, map, draft: { ...saved, content } };
}

export function parseFullReview(data: unknown): (Review & { content: ReviewReport }) | undefined {
  const review = parseReview(data);
  if (!review || !isRecord(data) || !isRecord(data.content)) return undefined;
  const { content } = data;
  const facts = parseFacts(content);
  const projectName = line(content.projectName);
  const light: Light | undefined = oneOf(LIGHTS, content.light);
  const summary = line(content.summary);
  const conclusion = free(content.conclusion);
  const findings = parseList(content.findings, parseReported);
  const checked = parseList(content.checked, parseCheck);
  const discarded = parseList(content.discarded, (item) => {
    const title = line(item.title);
    const reason = line(item.reason);
    return title && reason ? { title, reason } : undefined;
  });
  if (!facts || !projectName || !light || !summary || conclusion === undefined) return undefined;
  if (!findings || !checked || !discarded) return undefined;
  return {
    ...review,
    content: { ...facts, projectName, light, summary, conclusion, findings, checked, discarded },
  };
}
