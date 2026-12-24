import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Type } from "typebox";

import {
  clearSession,
  readSession,
  RETURN_PATTERN,
  setSession,
  startAttempt,
  takeAttempt,
} from "../auth/cookies.ts";
import { LoginError, type LoginProvider } from "../auth/provider.ts";
import { requireSameOrigin } from "../auth/same-origin.ts";
import { pkceChallenge } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import {
  createSession,
  deleteAllSessions,
  deleteSession,
  type Session,
  resumeSession,
} from "../db/sessions.ts";
import { readAccount, signInUser } from "../db/users.ts";
import { HttpError } from "../http-error.ts";
import { invitationRoutes } from "./invitation.ts";
import { Account, LogoutResult } from "./schemas.ts";

// Entrar, salir y "quién soy" (ADR-053, L1–L3), bajo /v1/auth. Solo existen si el login está
// configurado.

export interface AuthOptions {
  readonly db: Db;
  readonly provider: LoginProvider;
  readonly webOrigin: string;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];
const CODE_PATTERN = "^[A-Za-z0-9._~-]{1,512}$";

// Motivo que la web muestra al volver de un login fallido (`/?entrar=…`).
type LoginNotice = "error" | "correo-sin-verificar";

export const authRoutes: FastifyPluginAsyncTypebox<AuthOptions> = async (
  app,
  { db, provider, webOrigin, rateLimit },
) => {
  const READ = { rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } };
  const WRITE = { rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } };

  app.addHook("onRequest", async (_request, reply) => {
    // La URL de vuelta lleva el código: ni caché ni `Referer`.
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer");
  });

  const requireSession = async (request: FastifyRequest, reply: FastifyReply): Promise<Session> => {
    const secret = readSession(request);
    const session = secret === undefined ? undefined : await resumeSession(db, secret);
    if (session !== undefined) return session;
    if (secret !== undefined) clearSession(reply);
    throw new HttpError(401);
  };

  const failed = (reply: FastifyReply, notice: LoginNotice) =>
    reply.redirect(`${webOrigin}/?entrar=${notice}`, 302);

  app.get(
    "/login",
    {
      config: WRITE,
      schema: {
        summary: "Empieza el login: redirige al proveedor",
        querystring: Type.Object(
          { volver: Type.Optional(Type.String({ pattern: RETURN_PATTERN })) },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      const { state, codeVerifier } = startAttempt(reply, request.query.volver ?? "/");
      const url = provider.authorizationUrl({ state, codeChallenge: pkceChallenge(codeVerifier) });
      return reply.redirect(url, 302);
    },
  );

  app.get(
    "/callback",
    {
      config: WRITE,
      schema: {
        summary: "Vuelta del proveedor: abre la sesión y redirige a la web",
        // Sin validar aquí: cualquier vuelta mal formada acaba en la web con un aviso, no en JSON.
        querystring: Type.Object({
          code: Type.Optional(Type.Unknown()),
          state: Type.Optional(Type.Unknown()),
        }),
      },
    },
    async (request, reply) => {
      const attempt = takeAttempt(request, reply);
      const { code, state } = request.query;
      // `state` ata la vuelta al navegador que empezó el login (CSRF de login).
      if (attempt === undefined || state !== attempt.state) return failed(reply, "error");
      if (typeof code !== "string" || !new RegExp(CODE_PATTERN).test(code)) {
        return failed(reply, "error");
      }
      try {
        const user = await provider.exchange({ code, codeVerifier: attempt.codeVerifier });
        const userId = await signInUser(db, provider.id, user);
        // La sesión anterior de este navegador, si la había, deja de valer.
        const previous = readSession(request);
        const old = previous === undefined ? undefined : await resumeSession(db, previous);
        if (old !== undefined) await deleteSession(db, old);
        setSession(reply, await createSession(db, userId, user.providerSessionId));
      } catch (error) {
        if (!(error instanceof LoginError)) throw error;
        request.log.warn({ failure: error.failure }, "login fallido");
        const unverified = error.failure === "email_unverified";
        return failed(reply, unverified ? "correo-sin-verificar" : "error");
      }
      return reply.redirect(webOrigin + attempt.returnTo, 302);
    },
  );

  app.get(
    "/session",
    {
      config: READ,
      schema: {
        summary: "La persona de la sesión y sus workspaces",
        security: SECURITY,
        response: { 200: Account },
      },
    },
    async (request, reply) => {
      const session = await requireSession(request, reply);
      const account = await readAccount(db, session.userId);
      if (account === undefined) throw new HttpError(401);
      return account;
    },
  );

  await app.register(invitationRoutes, {
    prefix: "/invitation",
    db,
    webOrigin,
    requireSession,
    read: READ,
    write: WRITE,
  });

  const logout = (summary: string, close: (session: Session) => Promise<void>) => ({
    config: WRITE,
    schema: { summary, security: SECURITY, response: { 200: LogoutResult } },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      requireSameOrigin(request, webOrigin);
      const session = await requireSession(request, reply);
      await close(session);
      clearSession(reply);
      // La web navega a esta dirección para cerrar también la sesión del proveedor.
      const id = session.providerSessionId;
      return { redirectTo: id === null ? webOrigin : provider.logoutUrl(id) };
    },
  });

  app.post(
    "/logout",
    logout("Cierra esta sesión", (session) => deleteSession(db, session)),
  );
  app.post(
    "/logout-all",
    logout("Cierra todas las sesiones de la persona", (session) =>
      deleteAllSessions(db, session.userId),
    ),
  );
};
