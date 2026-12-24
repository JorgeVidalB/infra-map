import type { FastifyReply, FastifyRequest } from "fastify";

import { SESSION_MAX_DAYS } from "../domain/limits.ts";
import { INVITATION_PATH } from "../domain/invitations.ts";
import { randomSecret, SECRET_PATTERN } from "./secret.ts";

// Cookies del login (ADR-049, U3). El prefijo `__Host-` obliga al navegador a exigir `Secure`,
// `Path=/` y ningún `Domain`: otro subdominio no puede fijarlas. `Lax` deja que lleguen al volver
// de WorkOS (navegación GET) y las quita del resto de peticiones de otros sitios.

const SESSION_COOKIE = "__Host-im_session";
const LOGIN_COOKIE = "__Host-im_login";
const INVITATION_COOKIE = "__Host-im_invitation";
const INVITATION_MAX_AGE_SECONDS = 60 * 60;
const LOGIN_MAX_AGE_SECONDS = 10 * 60;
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

// Rutas de la web a las que se puede volver tras entrar. Una lista cerrada: nada de URLs libres,
// que servirían para llevar a otra página desde un enlace nuestro.
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const RETURN_PATTERN = `^(?:/|/w/${UUID}(?:/p/${UUID})?|${INVITATION_PATH})$`;
const RETURN_TO = new RegExp(RETURN_PATTERN);

/** Un login a medias: vive en el navegador que lo empezó, no en la base. */
export interface LoginAttempt {
  readonly state: string;
  readonly codeVerifier: string;
  readonly returnTo: string;
}

export function startAttempt(reply: FastifyReply, returnTo: string): LoginAttempt {
  const attempt = { state: randomSecret(), codeVerifier: randomSecret(), returnTo };
  reply.setCookie(LOGIN_COOKIE, `${attempt.state}.${attempt.codeVerifier}.${returnTo}`, {
    ...ATTRIBUTES,
    maxAge: LOGIN_MAX_AGE_SECONDS,
  });
  return attempt;
}

/** Lee el intento y borra su cookie: cada uno sirve una vez. */
export function takeAttempt(
  request: FastifyRequest,
  reply: FastifyReply,
): LoginAttempt | undefined {
  const value = request.cookies[LOGIN_COOKIE];
  if (value === undefined) return undefined;
  reply.clearCookie(LOGIN_COOKIE, ATTRIBUTES);
  const [state, codeVerifier, returnTo, ...rest] = value.split(".");
  if (state === undefined || !SECRET_PATTERN.test(state)) return undefined;
  if (codeVerifier === undefined || !SECRET_PATTERN.test(codeVerifier)) return undefined;
  if (returnTo === undefined || !RETURN_TO.test(returnTo) || rest.length > 0) return undefined;
  return { state, codeVerifier, returnTo };
}
