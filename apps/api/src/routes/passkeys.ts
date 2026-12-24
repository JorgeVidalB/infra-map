import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { FastifyReply, FastifyRequest } from "fastify";

import { setChallenge, takeChallenge } from "../auth/cookies.ts";
import { creationOptions, verifyCreation } from "../auth/webauthn.ts";
import { createChallenge, takeChallengeRow } from "../db/challenges.ts";
import type { Db } from "../db/database.ts";
import { addPasskey, deletePasskey, listPasskeys, storedKeys } from "../db/passkeys.ts";
import { countCodes, renewCodes } from "../db/recovery.ts";
import { deleteOtherSessions, type Session } from "../db/sessions.ts";
import { readAccount } from "../db/users.ts";
import { DomainError } from "../domain/errors.ts";
import { HttpError } from "../http-error.ts";
import {
  AddPasskeyBody,
  NoContent,
  PasskeyList,
  PasskeyOptions,
  PasskeyParams,
  RecoveryCodes,
} from "./schemas.ts";

// Las llaves y los códigos de la persona de la sesión (ADR-054, P4), bajo /v1/auth. Los cambios
// exigen haber entrado hace menos de 10 minutos: con una sesión robada no se puede añadir una llave
// ni echar a su dueño. El `Origin` ya lo comprueba auth.ts.

export interface PasskeyOptionsConfig {
  readonly db: Db;
  readonly webOrigin: string;
  readonly requireSession: (request: FastifyRequest, reply: FastifyReply) => Promise<Session>;
  readonly read: object;
  readonly write: object;
}

const SECURITY = [{ cookieAuth: [] }];

export const passkeyRoutes: FastifyPluginAsyncTypebox<PasskeyOptionsConfig> = async (
  app,
  { db, webOrigin, requireSession, read, write },
) => {
  const requireRecent = async (request: FastifyRequest, reply: FastifyReply): Promise<Session> => {
    const session = await requireSession(request, reply);
    if (!session.recent) throw new DomainError("recent_login_required");
    return session;
  };

  app.get(
    "/passkeys",
    {
      config: read,
      schema: {
        summary: "Las llaves de la persona y cuántos códigos le quedan",
        security: SECURITY,
        response: { 200: PasskeyList },
      },
    },
    async (request, reply) => {
      const { userId } = await requireSession(request, reply);
      const items = await listPasskeys(db, userId);
      return { items, recoveryCodesLeft: await countCodes(db, userId) };
    },
  );

  app.post(
    "/passkeys/options",
    {
      config: write,
      schema: {
        summary:
          "Empieza a añadir una llave (403 `recent_login_required` si hay que volver a entrar)",
        security: SECURITY,
        response: { 200: PasskeyOptions },
      },
    },
    async (request, reply) => {
      const { userId } = await requireRecent(request, reply);
      const account = await readAccount(db, userId);
      if (account === undefined) throw new HttpError(401);
      const existing = await storedKeys(db, userId);
      const challenge = await createChallenge(db, "add", userId);
      setChallenge(reply, challenge);
      return creationOptions(webOrigin, {
        challenge,
        userId,
        email: account.user.email,
        existing,
      });
    },
  );

  app.post(
    "/passkeys",
    {
      config: write,
      schema: {
        summary: "Añade la llave creada",
        security: SECURITY,
        body: AddPasskeyBody,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { userId } = await requireRecent(request, reply);
      const { credential, keyName } = request.body;
      const challenge = takeChallenge(request, reply);
      if (challenge === undefined) throw new HttpError(401);
      const row = await takeChallengeRow(db, "add", challenge);
      const key = await verifyCreation(webOrigin, challenge, credential);
      if (row?.userId !== userId || key === undefined) throw new HttpError(401);
      await addPasskey(db, userId, keyName, key);
      return reply.status(204).send(null);
    },
  );

  app.delete(
    "/passkeys/:passkeyId",
    {
      config: write,
      schema: {
        summary: "Borra una llave y cierra las demás sesiones (409 `last_passkey` si es la única)",
        security: SECURITY,
        params: PasskeyParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const session = await requireRecent(request, reply);
      await deletePasskey(db, session.userId, request.params.passkeyId);
      await deleteOtherSessions(db, session);
      return reply.status(204).send(null);
    },
  );

  app.post(
    "/recovery-codes",
    {
      config: write,
      schema: {
        summary: "Cambia todos los códigos por otros nuevos; se muestran una vez",
        security: SECURITY,
        response: { 200: RecoveryCodes },
      },
    },
    async (request, reply) => {
      const { userId } = await requireRecent(request, reply);
      return { recoveryCodes: await renewCodes(db, userId) };
    },
  );
};
