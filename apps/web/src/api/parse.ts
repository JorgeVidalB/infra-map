/**
 * Comprueba la forma de las respuestas de la API antes de usarlas (ADR-009). Cada función devuelve
 * `undefined` si algo no es lo esperado.
 */
import { isUuid } from "./ids.ts";

export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export interface Workspace {
  id: string;
  name: string;
  role: Role;
}

export interface Account {
  user: { id: string; email: string; name: string | undefined };
  workspaces: Workspace[];
}

export interface Project {
  id: string;
  name: string;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > TEXT_MAX) return undefined;
  return CONTROL.test(value) ? undefined : value;
}

function date(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parseRole(value: unknown): Role | undefined {
  return ROLES.find((role) => role === value);
}

/** Todos los elementos o ninguno: una lista a medias engañaría. */
function parseList<T>(
  value: unknown,
  parse: (item: Record<string, unknown>) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value) || value.length > ITEMS_MAX) return undefined;
  const items: T[] = [];
  for (const item of value) {
    const parsed = isRecord(item) ? parse(item) : undefined;
    if (parsed === undefined) return undefined;
    items.push(parsed);
  }
  return items;
}

function parseItems<T>(parse: (item: Record<string, unknown>) => T | undefined) {
  return (data: unknown) => (isRecord(data) ? parseList(data.items, parse) : undefined);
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
  return { user: { id, email, name: text(name) }, workspaces };
}

export const parseProjects = parseItems((item): Project | undefined => {
  const name = text(item.name);
  return isUuid(item.id) && name ? { id: item.id, name } : undefined;
});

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
