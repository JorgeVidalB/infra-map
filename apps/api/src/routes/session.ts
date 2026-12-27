import type { FastifyReply, FastifyRequest } from "fastify";

import { clearSession, readSession } from "../auth/cookies.ts";
import type { Db } from "../db/database.ts";
import { resumeSession, type Session } from "../db/sessions.ts";
import { HttpError } from "../http-error.ts";

/** La sesión de quien hace la petición, en las rutas que no son de un workspace. Sin ella, 401. */
export function sessionReader(db: Db) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<Session> => {
    const secret = readSession(request);
    const session = secret === undefined ? undefined : await resumeSession(db, secret);
    if (session !== undefined) return session;
    if (secret !== undefined) clearSession(reply);
    throw new HttpError(401);
  };
}
