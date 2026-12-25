import { randomUUID } from "node:crypto";

import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import {
  clearInvitation,
  clearSession,
  readInvitationCookie,
  readSession,
  setChallenge,
  setSession,
  takeChallenge,
} from "../auth/cookies.ts";
import { requireSameOrigin } from "../auth/same-origin.ts";
import {
  creationOptions,
  requestOptions,
  verifyCreation,
  verifyRequest,
} from "../auth/webauthn.ts";
import { createChallenge, takeChallengeRow } from "../db/challenges.ts";
import type { Db } from "../db/database.ts";
import { readInvitation } from "../db/invitations.ts";
import { findPasskey, recordUse } from "../db/passkeys.ts";
import { useCode } from "../db/recovery.ts";
import {
  createSession,
  deleteAllSessions,
  deleteSession,
  type Session,
  resumeSession,
} from "../db/sessions.ts";
import { signUp } from "../db/signup.ts";
import { deleteAccount, readAccount } from "../db/users.ts";
import { DomainError } from "../domain/errors.ts";
import { HttpError } from "../http-error.ts";
import { invitationRoutes } from "./invitation.ts";
import { passkeyRoutes } from "./passkeys.ts";
import {
  Account,
  LoginBody,
  NoContent,
  PasskeyOptions,
  RecoveryBody,
  SignupBody,
  SignupResult,
} from "./schemas.ts";

// Alta, entrada, recuperación y salida (ADR-053 y ADR-054), bajo /v1/auth. Solo existen si el login
// está configurado. Todo cambio exige el `Origin` de la web.

export interface AuthOptions {
  readonly db: Db;
  readonly webOrigin: string;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export const authRoutes: FastifyPluginAsyncTypebox<AuthOptions> = async (
  app,
  { db, webOrigin, rateLimit },
) => {
  const READ = { rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } };
  const WRITE = { rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } };

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (request.method !== "GET") requireSameOrigin(request, webOrigin);
  });

  const requireSession = async (request: FastifyRequest, reply: FastifyReply): Promise<Session> => {
    const secret = readSession(request);
    const session = secret === undefined ? undefined : await resumeSession(db, secret);
    if (session !== undefined) return session;
    if (secret !== undefined) clearSession(reply);
    throw new HttpError(401);
  };

  // Abre la sesión y cierra la anterior de este navegador, si la había.
  const openSession = async (request: FastifyRequest, reply: FastifyReply, userId: string) => {
    const previous = readSession(request);
    const old = previous === undefined ? undefined : await resumeSession(db, previous);
    if (old !== undefined) await deleteSession(db, old);
    setSession(reply, await createSession(db, userId));
  };

  app.post(
    "/login/options",
    {
      config: WRITE,
      schema: {
        summary: "Empieza la entrada: opciones para `navigator.credentials.get`",
        response: { 200: PasskeyOptions },
      },
    },
    async (_request, reply) => {
      const challenge = await createChallenge(db, "login");
      setChallenge(reply, challenge);
      return requestOptions(webOrigin, challenge);
    },
  );

  app.post(
    "/login",
    {
      config: WRITE,
      schema: {
        summary: "Entra con una llave de acceso (401 si no vale, sin decir por qué)",
        body: LoginBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { credential } = request.body;
      const challenge = takeChallenge(request, reply);
      if (challenge === undefined) throw new HttpError(401);
      if ((await takeChallengeRow(db, "login", challenge)) === undefined) throw new HttpError(401);
      const key = await findPasskey(db, credential.id);
      if (key === undefined) throw new HttpError(401);
      const use = await verifyRequest(webOrigin, challenge, credential, key);
      if (use === undefined) throw new HttpError(401);
      await recordUse(db, key, use);
      await openSession(request, reply, key.userId);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/signup/options",
    {
      config: WRITE,
      schema: {
        summary: "Empieza el alta con la invitación guardada (404 si no vale)",
        response: { 200: PasskeyOptions },
      },
    },
    async (request, reply) => {
      const secret = readInvitationCookie(request);
      if (secret === undefined) throw new DomainError("not_found");
      const { email } = await readInvitation(db, secret);
      const userId = randomUUID();
      const challenge = await createChallenge(db, "signup", userId);
      setChallenge(reply, challenge);
      return creationOptions(webOrigin, { challenge, userId, email, existing: [] });
    },
  );

  app.post(
    "/signup",
    {
      config: WRITE,
      schema: {
        summary: "Crea la cuenta con su llave, acepta la invitación y entra. Los códigos, una vez",
        body: SignupBody,
        response: { 201: SignupResult },
      },
    },
    async (request, reply) => {
      const { credential, keyName, name } = request.body;
      const invitationSecret = readInvitationCookie(request);
      const challenge = takeChallenge(request, reply);
      if (invitationSecret === undefined) throw new DomainError("not_found");
      if (challenge === undefined) throw new HttpError(401);
      const userId = (await takeChallengeRow(db, "signup", challenge))?.userId;
      const key = await verifyCreation(webOrigin, challenge, credential);
      if (typeof userId !== "string" || key === undefined) throw new HttpError(401);
      const created = await signUp(db, { userId, name, invitationSecret, keyName, key });
      clearInvitation(reply);
      await openSession(request, reply, userId);
      return reply.status(201).send(created);
    },
  );

  app.post(
    "/recovery",
    {
      config: WRITE,
      schema: {
        summary: "Entra con un código de recuperación, lo gasta y cierra las demás sesiones",
        body: RecoveryBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const userId = await useCode(db, request.body.code);
      if (userId === undefined) throw new HttpError(401);
      await openSession(request, reply, userId);
      return reply.status(204).send(null);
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
    requireSession,
    read: READ,
    write: WRITE,
  });

  await app.register(passkeyRoutes, {
    db,
    webOrigin,
    requireSession,
    read: READ,
    write: WRITE,
  });

  app.delete(
    "/account",
    {
      config: WRITE,
      schema: {
        summary: "Borra la cuenta de la persona; no se puede deshacer",
        description:
          "409 `last_owner` si es el único dueño de un workspace; 403 `recent_login_required` si hay que " +
          "volver a entrar.",
        security: SECURITY,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const session = await requireSession(request, reply);
      if (!session.recent) throw new DomainError("recent_login_required");
      await deleteAccount(db, session.userId);
      clearSession(reply);
      return reply.status(204).send(null);
    },
  );

  const logout = (summary: string, close: (session: Session) => Promise<void>) => ({
    config: WRITE,
    schema: { summary, security: SECURITY, response: { 204: NoContent } },
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      await close(await requireSession(request, reply));
      clearSession(reply);
      return reply.status(204).send(null);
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
