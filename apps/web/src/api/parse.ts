/**
 * Comprueba la forma de las respuestas de la API antes de usarlas (ADR-009). Cada función devuelve
 * `undefined` si algo no es lo esperado.
 */
import { LIGHTS } from "@infra-map/graph-schema/problems";
import type { ChangeCounts } from "@infra-map/graph-schema/compare";
import type { SavedMap } from "../graph/changes.ts";
import type { Health } from "../graph/health.ts";
import { isUuid } from "./ids.ts";

export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface Workspace {
  id: string;
  name: string;
  role: Role;
}

export interface Account {
  user: {
    id: string;
    email: string;
    name: string | undefined;
    /** Si puede crear workspaces (ADR-065). */
    canCreateWorkspaces: boolean;
  };
  workspaces: Workspace[];
}

/** Cómo va un workspace, con todos sus proyectos (ADR-065). */
export interface WorkspaceSummary {
  workspaceId: string;
  projectCount: number;
  urgentCount: number;
  openTasks: number;
}

export interface Project {
  id: string;
  name: string;
}

/** Si GitHub deja leer un repositorio: `removed` exige conectarlo otra vez (ADR-057, K5). */
const REPOSITORY_ACCESS = ["ok", "suspended", "removed"] as const;
export type RepositoryAccess = (typeof REPOSITORY_ACCESS)[number];

/** Un repositorio de GitHub conectado a un proyecto. */
export interface GithubConnection {
  id: string;
  githubId: number;
  fullName: string;
  access: RepositoryAccess;
  project: Project;
  connectedAt: Date;
}

export const JOB_ERRORS = [
  "no_access",
  "empty",
  "too_large",
  "timeout",
  "github",
  "history_full",
  "internal",
] as const;
export type JobError = (typeof JOB_ERRORS)[number];

/** El último análisis en segundo plano de un proyecto (ADR-056). */
export type Job = { projectId: string } & (
  | { state: "queued"; startsAt: Date }
  | { state: "running" }
  | { state: "done"; unchanged: boolean; finishedAt: Date }
  | { state: "failed"; error: JobError }
);

export const CHECK_STATES = ["ok", "failed", "running", "stopped"] as const;

/** El último resultado de una comprobación de GitHub Actions (ADR-059). */
export interface Check {
  name: string;
  state: (typeof CHECK_STATES)[number];
  url: string;
}

export interface ProjectChecks {
  projectId: string;
  /** Falso si falta aprobar en GitHub el permiso para leerlas. */
  allowed: boolean;
  checkedAt: Date;
  checks: Check[];
}

const PROPOSAL_STATES = ["creating", "open", "merged", "closed"] as const;

/** La última propuesta de cambios de un proyecto (ADR-060). */
export interface Proposal {
  projectId: string;
  state: (typeof PROPOSAL_STATES)[number];
  /** El PR; sin él mientras se crea. */
  url: string | undefined;
  /** Cuántas piezas cambia. */
  changes: number;
  checks: Check[];
  /** Quién la hizo, si sigue en el workspace. */
  author: string | undefined;
  createdAt: Date;
  checkedAt: Date;
}

export interface Editing {
  /** Si la API puede proponer cambios. */
  enabled: boolean;
  /** Proyectos en los que GitHub nos da permiso. */
  projects: string[];
  items: Proposal[];
}

export const TASK_KINDS = ["request", "problem"] as const;
export const TASK_PRIORITIES = ["high", "normal", "low"] as const;
export const TASK_STATES = ["pending", "doing", "review", "done", "discarded"] as const;
export type TaskState = (typeof TASK_STATES)[number];

/** Una pieza del mapa a la que afecta una tarea. */
export interface TaskPiece {
  id: string;
  name: string;
}

/** Lo que se puede escribir en una tarea (ADR-064). */
export interface TaskFields {
  title: string;
  detail: string;
  priority: (typeof TASK_PRIORITIES)[number];
  pieces: TaskPiece[];
  assigneeId: string | null;
}

const PULL_STATES = ["open", "merged", "closed"] as const;

export interface TaskPull {
  number: number;
  state: (typeof PULL_STATES)[number];
  url: string;
  checkedAt: Date;
}

export interface NewTask extends TaskFields {
  kind: (typeof TASK_KINDS)[number];
  ruleId: string | null;
}

export interface Task extends Omit<NewTask, "assigneeId" | "ruleId"> {
  id: string;
  state: TaskState;
  /** El aviso del informe del que salió. */
  ruleId: string | undefined;
  assignee: { userId: string; name: string } | undefined;
  /** El cambio de GitHub que la resuelve. */
  pull: TaskPull | undefined;
  /** Quién la creó, si sigue teniendo cuenta. */
  author: string | undefined;
  createdAt: Date;
}

/** Aún hay que atenderla. */
export const isOpenTask = ({ state }: Pick<Task, "state">) =>
  state !== "done" && state !== "discarded";

export const TEMPLATE_IDS = ["web-react", "api-go", "api-python"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/** Una pieza que se quiere añadir (ADR-062). */
export interface NewPiece {
  template: TemplateId;
  name: string;
  /** Carpeta que la contiene; vacía, la raíz. */
  folder: string;
}

/** Qué se crearía al añadirla. */
export interface PiecePreview {
  /** Carpeta de la pieza. */
  path: string;
  /** Sus archivos, dentro de esa carpeta. */
  files: string[];
}

export const START_APIS = ["api-go", "api-python"] as const;

/** Con qué piezas nace un proyecto (ADR-063). */
export interface StartPieces {
  web: boolean;
  api: (typeof START_APIS)[number] | null;
}

/** La última pieza propuesta en un proyecto. */
export interface Piece {
  projectId: string;
  path: string;
  state: (typeof PROPOSAL_STATES)[number];
  /** El PR; sin él mientras se crea. */
  url: string | undefined;
  checks: Check[];
  /** Quién la propuso, si sigue en el workspace. */
  author: string | undefined;
  checkedAt: Date;
}

const FIX_STATES = ["preparing", "open", "merged", "closed", "failed"] as const;
const FIX_ERRORS = ["editing_disabled", "github", "nothing_to_fix", "timeout", "internal"] as const;
export type FixError = (typeof FIX_ERRORS)[number];

/** Un archivo y las líneas del aviso en él. */
export interface FixPlace {
  path: string;
  lines: number[];
}

/** El último arreglo de un aviso de un proyecto (ADR-061). */
export interface Fix {
  projectId: string;
  ruleId: string;
  state: (typeof FIX_STATES)[number];
  /** Por qué no se abrió el PR. */
  error: FixError | undefined;
  /** El PR, si se abrió. */
  url: string | undefined;
  fixed: FixPlace[];
  /** Lo que hay que arreglar a mano. */
  pending: FixPlace[];
  checks: Check[];
  /** Quién lo pidió, si sigue en el workspace. */
  author: string | undefined;
  checkedAt: Date;
}

/** Un repositorio de GitHub que esta persona puede conectar. */
export interface GithubOffer {
  githubId: number;
  fullName: string;
  isPrivate: boolean;
  connected: boolean;
}

export interface Member {
  userId: string;
  email: string;
  name: string | undefined;
  role: Role;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  expiresAt: Date;
}

export interface ReceivedInvitation {
  email: string;
  workspace: string;
  role: Role;
}

export interface ApiToken {
  id: string;
  name: string;
  canWrite: boolean;
  expiresAt: Date;
}

export interface Passkey {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: Date;
  lastUsedAt: Date | undefined;
}

export interface Passkeys {
  items: Passkey[];
  recoveryCodesLeft: number;
}

const ITEMS_MAX = 500;
// El máximo de la API (MAX_GITHUB_OFFERS).
const OFFERS_MAX = 1000;
const GITHUB_ORIGIN = "https://github.com";
const TEXT_MAX = 254;
// oxlint-disable-next-line no-control-regex -- se buscan justo los caracteres de control
const CONTROL = /\p{Cc}/u;
const RECOVERY_CODE = /^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){3}$/;
const TOKEN = /^im_[A-Za-z0-9_-]{43}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
export const INVITATION_PATH = "/invitacion";

/** El secreto de un enlace de invitación, si tiene su forma. */
export function isInvitationSecret(value: string): boolean {
  return SECRET.test(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function text(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > TEXT_MAX) return undefined;
  return CONTROL.test(value) ? undefined : value;
}

export function date(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parseRole(value: unknown): Role | undefined {
  return ROLES.find((role) => role === value);
}

/** Todos los elementos o ninguno: una lista a medias engañaría. */
export function parseList<T>(
  value: unknown,
  parse: (item: Record<string, unknown>) => T | undefined,
  max = ITEMS_MAX,
): T[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const items: T[] = [];
  for (const item of value) {
    const parsed = isRecord(item) ? parse(item) : undefined;
    if (parsed === undefined) return undefined;
    items.push(parsed);
  }
  return items;
}

export function parseItems<T>(
  parse: (item: Record<string, unknown>) => T | undefined,
  max?: number,
) {
  return (data: unknown) => (isRecord(data) ? parseList(data.items, parse, max) : undefined);
}

export function parseAccount(data: unknown): Account | undefined {
  if (!isRecord(data) || !isRecord(data.user)) return undefined;
  const { id, name } = data.user;
  const email = text(data.user.email);
  const workspaces = parseList(data.workspaces, (item) => {
    const role = parseRole(item.role);
    const label = text(item.name);
    return isUuid(item.id) && label && role ? { id: item.id, name: label, role } : undefined;
  });
  if (!isUuid(id) || !email || !workspaces) return undefined;
  const canCreateWorkspaces = data.user.canCreateWorkspaces === true;
  return { user: { id, email, name: text(name), canCreateWorkspaces }, workspaces };
}

function parseProject(item: Record<string, unknown>): Project | undefined {
  const name = text(item.name);
  return isUuid(item.id) && name ? { id: item.id, name } : undefined;
}

export const parseProjects = parseItems(parseProject);

const isGithubId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

/** Los ids de los análisis de un proyecto, del más reciente al más antiguo. */
export const parseAnalysisIds = parseItems(({ id }) => (isUuid(id) ? id : undefined));

const parseConnections = parseItems((item): GithubConnection | undefined => {
  const fullName = text(item.fullName);
  const project = isRecord(item.project) ? parseProject(item.project) : undefined;
  const connectedAt = date(item.connectedAt);
  const access = REPOSITORY_ACCESS.find((value) => value === item.access);
  const { id, githubId } = item;
  return isUuid(id) && isGithubId(githubId) && fullName && access && project && connectedAt
    ? { id, githubId, fullName, access, project, connectedAt }
    : undefined;
});

const parseJobItems = parseItems((item): Job | undefined => {
  const { projectId, state, unchanged } = item;
  if (!isUuid(projectId)) return undefined;
  if (state === "running") return { projectId, state };
  if (state === "queued") {
    const startsAt = date(item.startsAt);
    return startsAt && { projectId, state, startsAt };
  }
  if (state === "failed") {
    const error = JOB_ERRORS.find((code) => code === item.error);
    return error && { projectId, state, error };
  }
  const finishedAt = date(item.finishedAt);
  return state === "done" && typeof unchanged === "boolean" && finishedAt
    ? { projectId, state, unchanged, finishedAt }
    : undefined;
});

export function parseJobs(data: unknown): { enabled: boolean; items: Job[] } | undefined {
  const items = parseJobItems(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  return { enabled: data.enabled, items };
}

function parseCheck(item: Record<string, unknown>): Check | undefined {
  const name = text(item.name);
  const url = text(item.url);
  const state = CHECK_STATES.find((value) => value === item.state);
  return name && url && state ? { name, state, url } : undefined;
}

const parseCheckItems = parseItems((item): ProjectChecks | undefined => {
  const { projectId, allowed } = item;
  const checkedAt = date(item.checkedAt);
  const checks = parseList(item.checks, parseCheck);
  return isUuid(projectId) && typeof allowed === "boolean" && checkedAt && checks
    ? { projectId, allowed, checkedAt, checks }
    : undefined;
});

export function parseChecks(
  data: unknown,
): { enabled: boolean; items: ProjectChecks[] } | undefined {
  const items = parseCheckItems(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  return { enabled: data.enabled, items };
}

const parseProposals = parseItems((item): Proposal | undefined => {
  const { projectId, edits } = item;
  const state = PROPOSAL_STATES.find((value) => value === item.state);
  const checks = parseList(item.checks, parseCheck);
  const createdAt = date(item.createdAt);
  const checkedAt = date(item.checkedAt);
  if (!isUuid(projectId) || !state || !Array.isArray(edits)) return undefined;
  if (!checks || !createdAt || !checkedAt) return undefined;
  const [url, author] = [text(item.url), text(item.author)];
  return { projectId, state, url, changes: edits.length, checks, author, createdAt, checkedAt };
});

export function parseEditing(data: unknown): Editing | undefined {
  const items = parseProposals(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  const { enabled, projects } = data;
  if (!Array.isArray(projects) || projects.length > ITEMS_MAX) return undefined;
  return projects.every(isUuid) ? { enabled, projects, items } : undefined;
}

const parsePieceItems = parseItems((item): Piece | undefined => {
  const { projectId } = item;
  const path = text(item.path);
  const state = PROPOSAL_STATES.find((value) => value === item.state);
  const checks = parseList(item.checks, parseCheck);
  const checkedAt = date(item.checkedAt);
  if (!isUuid(projectId) || !path || !state || !checks || !checkedAt) return undefined;
  const [url, author] = [text(item.url), text(item.author)];
  return { projectId, path, state, url, checks, author, checkedAt };
});

export function parsePieces(data: unknown): { enabled: boolean; items: Piece[] } | undefined {
  const items = parsePieceItems(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  return { enabled: data.enabled, items };
}

/** Los archivos que se crearían. */
export function parseFiles(data: unknown): string[] | undefined {
  if (!isRecord(data) || !Array.isArray(data.files) || data.files.length > ITEMS_MAX) {
    return undefined;
  }
  const files = data.files.map(text);
  return files.every((file) => file !== undefined) ? files : undefined;
}

export function parsePiecePreview(data: unknown): PiecePreview | undefined {
  const files = parseFiles(data);
  const path = isRecord(data) ? text(data.path) : undefined;
  return path && files ? { path, files } : undefined;
}

function parseFixPlace({ path, lines }: Record<string, unknown>): FixPlace | undefined {
  const file = text(path);
  if (!file || !Array.isArray(lines) || lines.length > ITEMS_MAX) return undefined;
  return lines.every((line) => Number.isSafeInteger(line)) ? { path: file, lines } : undefined;
}

const parseFixItems = parseItems((item): Fix | undefined => {
  const { projectId } = item;
  const ruleId = text(item.ruleId);
  const state = FIX_STATES.find((value) => value === item.state);
  const fixed = parseList(item.fixed, parseFixPlace);
  const pending = parseList(item.pending, parseFixPlace);
  const checks = parseList(item.checks, parseCheck);
  const checkedAt = date(item.checkedAt);
  if (!isUuid(projectId) || !ruleId || !state) return undefined;
  if (!fixed || !pending || !checks || !checkedAt) return undefined;
  const error = FIX_ERRORS.find((value) => value === item.error);
  const [url, author] = [text(item.url), text(item.author)];
  return { projectId, ruleId, state, error, url, fixed, pending, checks, author, checkedAt };
});

export function parseFixes(data: unknown): { enabled: boolean; items: Fix[] } | undefined {
  const items = parseFixItems(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  return { enabled: data.enabled, items };
}

export function parseGithub(
  data: unknown,
): { enabled: boolean; items: GithubConnection[] } | undefined {
  const items = parseConnections(data);
  if (!isRecord(data) || typeof data.enabled !== "boolean" || !items) return undefined;
  return { enabled: data.enabled, items };
}

export const parseGithubOffers = parseItems((item): GithubOffer | undefined => {
  const { githubId } = item;
  const fullName = text(item.fullName);
  if (!isGithubId(githubId) || !fullName) return undefined;
  return {
    githubId,
    fullName,
    isPrivate: item.private === true,
    connected: item.connected === true,
  };
}, OFFERS_MAX);

/** La dirección a la que sale el navegador: solo vale si es de GitHub. */
export function parseGithubUrl(data: unknown): string | undefined {
  if (!isRecord(data) || typeof data.url !== "string" || !URL.canParse(data.url)) return undefined;
  const url = new URL(data.url);
  return url.origin === GITHUB_ORIGIN ? url.href : undefined;
}

// Los máximos de la API, en unidades UTF-16.
const TASK_TITLE_MAX = 2 * 200;
const TASK_DETAIL_MAX = 2 * 5000;

/** Un texto que puede tener saltos de línea o estar vacío. */
export function longText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

function parsePull(data: unknown): TaskPull | undefined {
  if (!isRecord(data)) return undefined;
  const state = PULL_STATES.find((value) => value === data.state);
  const url = parseGithubUrl(data);
  const checkedAt = date(data.checkedAt);
  const { number } = data;
  if (!isGithubId(number) || !state || !url || !checkedAt) return undefined;
  return { number, state, url, checkedAt };
}

export function parseTask(data: unknown): Task | undefined {
  if (!isRecord(data) || !isUuid(data.id)) return undefined;
  const kind = TASK_KINDS.find((value) => value === data.kind);
  const priority = TASK_PRIORITIES.find((value) => value === data.priority);
  const state = TASK_STATES.find((value) => value === data.state);
  const title = longText(data.title, TASK_TITLE_MAX);
  const detail = longText(data.detail, TASK_DETAIL_MAX);
  const createdAt = date(data.createdAt);
  const pieces = parseList(data.pieces, (item) => {
    const id = text(item.id);
    const name = longText(item.name, TASK_TITLE_MAX);
    return id && name ? { id, name } : undefined;
  });
  if (!kind || !priority || !state || !title || detail === undefined || !createdAt || !pieces) {
    return undefined;
  }
  let assignee: Task["assignee"];
  if (isRecord(data.assignee)) {
    const name = text(data.assignee.name);
    if (!isUuid(data.assignee.userId) || !name) return undefined;
    assignee = { userId: data.assignee.userId, name };
  }
  const pull = parsePull(data.pull);
  if (isRecord(data.pull) && !pull) return undefined;
  return {
    id: data.id,
    kind,
    title,
    detail,
    priority,
    state,
    pieces,
    ruleId: text(data.ruleId),
    assignee,
    pull,
    author: text(data.author),
    createdAt,
  };
}

export const COMMIT = /^[0-9a-f]{7,64}$/;

export const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export const parseWorkspaceSummaries = parseItems((item): WorkspaceSummary | undefined => {
  const { workspaceId, projectCount, urgentCount, openTasks } = item;
  return isUuid(workspaceId) && isCount(projectCount) && isCount(urgentCount) && isCount(openTasks)
    ? { workspaceId, projectCount, urgentCount, openTasks }
    : undefined;
});

export const parseCreatedId = (data: unknown): string | undefined =>
  isRecord(data) && isUuid(data.id) ? data.id : undefined;

export const parseHealth = parseItems((item): Health | undefined => {
  const { projectId, report, newRules, tasks } = item;
  if (!isUuid(projectId) || typeof newRules !== "boolean" || !isRecord(tasks)) return undefined;
  const { open, high, review } = tasks;
  if (!isCount(open) || !isCount(high) || !isCount(review)) return undefined;
  const health = { projectId, report: undefined, newRules, tasks: { open, high, review } };
  if (!isRecord(report)) return health;
  const parsed = parseReport(report);
  return parsed && { ...health, report: parsed };
});

function parseReport(data: Record<string, unknown>): Health["report"] {
  const { problemCount, urgentCount } = data;
  const light = LIGHTS.find((value) => value === data.light);
  if (!light || !isCount(problemCount) || !isCount(urgentCount)) return undefined;
  return { light, problemCount, urgentCount };
}

function parseChanges(data: Record<string, unknown>): ChangeCounts | undefined {
  const { nodesAdded, nodesRemoved, nodesChanged, edgesAdded, edgesRemoved } = data;
  const { problemsAdded, problemsRemoved } = data;
  if (!isCount(nodesAdded) || !isCount(nodesRemoved) || !isCount(nodesChanged)) return undefined;
  if (!isCount(edgesAdded) || !isCount(edgesRemoved)) return undefined;
  if (!isCount(problemsAdded) || !isCount(problemsRemoved)) return undefined;
  return {
    nodesAdded,
    nodesRemoved,
    nodesChanged,
    edgesAdded,
    edgesRemoved,
    problemsAdded,
    problemsRemoved,
  };
}

/** Los mapas guardados de un proyecto, del más reciente al más antiguo (ADR-066). */
export const parseSavedMaps = parseItems((item): SavedMap | undefined => {
  const { id } = item;
  const createdAt = date(item.createdAt);
  const commit = text(item.commitSha);
  if (!isUuid(id) || !createdAt) return undefined;
  return {
    id,
    createdAt,
    commitSha: commit !== undefined && COMMIT.test(commit) ? commit : undefined,
    analyzerVersion: text(item.analyzerVersion),
    report: isRecord(item.report) ? parseReport(item.report) : undefined,
    changes: isRecord(item.changes) ? parseChanges(item.changes) : undefined,
  };
});

export const parseTasks = parseItems(parseTask);

export const parseMembers = parseItems((item): Member | undefined => {
  const email = text(item.email);
  const role = parseRole(item.role);
  if (!isUuid(item.userId) || !email || !role) return undefined;
  return { userId: item.userId, email, name: text(item.name), role };
});

export const parseInvitations = parseItems((item): Invitation | undefined => {
  const email = text(item.email);
  const role = parseRole(item.role);
  const expiresAt = date(item.expiresAt);
  return isUuid(item.id) && email && role && expiresAt
    ? { id: item.id, email, role, expiresAt }
    : undefined;
});

export const parseTokens = parseItems((item): ApiToken | undefined => {
  const name = text(item.name);
  const expiresAt = date(item.expiresAt);
  if (!isUuid(item.id) || !name || !expiresAt || !Array.isArray(item.scopes)) return undefined;
  return { id: item.id, name, canWrite: item.scopes.includes("write"), expiresAt };
});

const parsePasskeyItems = parseItems((item): Passkey | undefined => {
  const name = text(item.name);
  const createdAt = date(item.createdAt);
  if (!isUuid(item.id) || !name || !createdAt) return undefined;
  const { id, lastUsedAt } = item;
  return { id, name, backedUp: item.backedUp === true, createdAt, lastUsedAt: date(lastUsedAt) };
});

export function parsePasskeys(data: unknown): Passkeys | undefined {
  const items = parsePasskeyItems(data);
  const left = isRecord(data) ? data.recoveryCodesLeft : undefined;
  if (!items || typeof left !== "number" || !Number.isSafeInteger(left)) return undefined;
  return { items, recoveryCodesLeft: left };
}

export function parseReceivedInvitation(data: unknown): ReceivedInvitation | undefined {
  if (!isRecord(data) || !isRecord(data.workspace)) return undefined;
  const email = text(data.email);
  const workspace = text(data.workspace.name);
  const role = parseRole(data.role);
  return email && workspace && role ? { email, workspace, role } : undefined;
}

/** El enlace de una invitación nueva: solo vale si es de esta misma web. */
export function parseInvitationUrl(data: unknown): string | undefined {
  if (!isRecord(data) || typeof data.url !== "string") return undefined;
  const prefix = `${location.origin}${INVITATION_PATH}#`;
  const { url } = data;
  return url.startsWith(prefix) && isInvitationSecret(url.slice(prefix.length)) ? url : undefined;
}

export function parseNewToken(data: unknown): string | undefined {
  if (!isRecord(data) || typeof data.token !== "string") return undefined;
  return TOKEN.test(data.token) ? data.token : undefined;
}

export function parseWorkspaceId(data: unknown): string | undefined {
  return isRecord(data) && isUuid(data.workspaceId) ? data.workspaceId : undefined;
}

export function parseRecoveryCodes(data: unknown): string[] | undefined {
  const codes = isRecord(data) ? data.recoveryCodes : undefined;
  if (!Array.isArray(codes) || codes.length === 0 || codes.length > 20) return undefined;
  return codes.every((code) => typeof code === "string" && RECOVERY_CODE.test(code))
    ? (codes as string[])
    : undefined;
}

export function parseSignup(
  data: unknown,
): { workspaceId: string; recoveryCodes: string[] } | undefined {
  const workspaceId = parseWorkspaceId(data);
  const recoveryCodes = parseRecoveryCodes(data);
  return workspaceId && recoveryCodes ? { workspaceId, recoveryCodes } : undefined;
}

/** Las opciones de WebAuthn las interpreta el navegador: aquí basta con que sean un objeto. */
export function parseOptions(data: unknown): Record<string, unknown> | undefined {
  return isRecord(data) ? data : undefined;
}
