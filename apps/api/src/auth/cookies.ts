import type { FastifyReply, FastifyRequest } from "fastify";

import { CHALLENGE_MINUTES, SESSION_MAX_DAYS } from "../domain/limits.ts";
import { SECRET_PATTERN } from "./secret.ts";

// Cookies del login (ADR-049, U3). El prefijo `__Host-` obliga al navegador a exigir `Secure`,
// `Path=/` y ningún `Domain`: otro subdominio no puede fijarlas. `Lax` las
// quita de las peticiones de otros sitios, salvo al seguir un enlace a la web.

const SESSION_COOKIE = "__Host-im_session";
const CHALLENGE_COOKIE = "__Host-im_challenge";
const INVITATION_COOKIE = "__Host-im_invitation";
const GITHUB_COOKIE = "__Host-im_github";
const GITHUB_MAX_AGE_SECONDS = 60 * 60;
const INVITATION_MAX_AGE_SECONDS = 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;

const ATTRIBUTES = { path: "/", secure: true, httpOnly: true, sameSite: "lax" } as const;

export function readSession(request: FastifyRequest): string | undefined {
  const value = request.cookies[SESSION_COOKIE];
  return value !== undefined && SECRET_PATTERN.test(value) ? value : undefined;
}

export function setSession(reply: FastifyReply, secret: string): void {
  reply.setCookie(SESSION_COOKIE, secret, {
    ...ATTRIBUTES,
    maxAge: SESSION_MAX_DAYS * DAY_SECONDS,
  });
}

export function clearSession(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, ATTRIBUTES);
}

/** Secreto de una invitación mientras la persona entra. */
export function readInvitationCookie(request: FastifyRequest): string | undefined {
  const value = request.cookies[INVITATION_COOKIE];
  return value !== undefined && SECRET_PATTERN.test(value) ? value : undefined;
}

export function setInvitation(reply: FastifyReply, secret: string): void {
  reply.setCookie(INVITATION_COOKIE, secret, { ...ATTRIBUTES, maxAge: INVITATION_MAX_AGE_SECONDS });
}

export function clearInvitation(reply: FastifyReply): void {
  reply.clearCookie(INVITATION_COOKIE, ATTRIBUTES);
}

/** El reto en curso ata la respuesta de la llave al navegador que la pidió. */
export function setChallenge(reply: FastifyReply, challenge: string): void {
  reply.setCookie(CHALLENGE_COOKIE, challenge, {
    ...ATTRIBUTES,
    maxAge: CHALLENGE_MINUTES * 60,
  });
}

/** Lee el reto y borra su cookie: cada uno sirve una vez. */
export function takeChallenge(request: FastifyRequest, reply: FastifyReply): string | undefined {
  const value = request.cookies[CHALLENGE_COOKIE];
  if (value === undefined) return undefined;
  reply.clearCookie(CHALLENGE_COOKIE, ATTRIBUTES);
  return SECRET_PATTERN.test(value) ? value : undefined;
}

/** Conexión con GitHub en curso (ADR-055): ata la vuelta al navegador que la empezó. */
export interface GithubFlow {
  /** `state` de OAuth. */
  readonly state: string;
  /** Verificador de PKCE. */
  readonly verifier: string;
  readonly workspaceId: string;
  /** La persona ya pasó por la página de instalación: no se la manda otra vez. */
  readonly installed: boolean;
}

const GITHUB_FLOW = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})\.([0-9a-f-]{36})\.([01])$/;

export function setGithubFlow(reply: FastifyReply, flow: GithubFlow): void {
  const value = [flow.state, flow.verifier, flow.workspaceId, flow.installed ? "1" : "0"].join(".");
  reply.setCookie(GITHUB_COOKIE, value, { ...ATTRIBUTES, maxAge: GITHUB_MAX_AGE_SECONDS });
}

export function readGithubFlow(request: FastifyRequest): GithubFlow | undefined {
  const match = GITHUB_FLOW.exec(request.cookies[GITHUB_COOKIE] ?? "");
  if (match === null) return undefined;
  const [, state = "", verifier = "", workspaceId = "", installed] = match;
  return { state, verifier, workspaceId, installed: installed === "1" };
}

export function clearGithubFlow(reply: FastifyReply): void {
  reply.clearCookie(GITHUB_COOKIE, ATTRIBUTES);
}
