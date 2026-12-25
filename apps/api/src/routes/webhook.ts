import { createHmac, timingSafeEqual } from "node:crypto";

import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { Type } from "typebox";

import type { WatchFilter } from "../db/jobs.ts";
import { WEBHOOK_MAX_BYTES, WEBHOOK_RATE_PER_MINUTE } from "../domain/limits.ts";
import { GithubError, Id, parse } from "../github/http.ts";
import { HttpError } from "../http-error.ts";

// Avisos de GitHub (ADR-051, G5, y ADR-057). Un aviso solo despierta: de él se leen ids y la rama, y lo
// que pasó se pregunta a GitHub. Por eso uno repetido o viejo no cambia nada.
// Referencia: https://docs.github.com/en/webhooks/webhook-events-and-payloads

const MINUTE_MS = 60_000;
// GitHub da por fallido lo que tarda más de 10 segundos. Lo que siga a medias termina después.
const ANSWER_MS = 7000;
const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/;

const Push = Type.Object({
  ref: Type.String(),
  repository: Type.Object({ id: Id, default_branch: Type.String() }),
});
const Installation = Type.Object({ installation: Type.Object({ id: Id }) });

export interface WebhookOptions {
  readonly secret: string;
  /** Pregunta a GitHub por esos repositorios, ahora o en una tarea aparte (en la nube). */
  readonly check: (filter: WatchFilter) => Promise<void>;
}

function signatureOf(request: FastifyRequest): Buffer {
  const header = request.headers["x-hub-signature-256"];
  const hex = typeof header === "string" ? SIGNATURE_PATTERN.exec(header)?.[1] : undefined;
  if (hex === undefined) throw new HttpError(401);
  return Buffer.from(hex, "hex");
}

/** Por qué repositorios hay que preguntar. Nada si el aviso no interesa. */
function affected(event: unknown, body: string): WatchFilter | undefined {
  if (event === "push") {
    const { ref, repository } = parse(Push, body);
    // Solo la rama por defecto (K2).
    return ref === `refs/heads/${repository.default_branch}`
      ? { githubId: repository.id }
      : undefined;
  }
  if (event === "installation" || event === "installation_repositories") {
    return { installationId: parse(Installation, body).installation.id };
  }
  return undefined;
}

/** Bajo /v1/github. No sale en la documentación: solo la usa GitHub. */
export const webhookRoutes: FastifyPluginAsync<WebhookOptions> = async (app, { secret, check }) => {
  // El cuerpo llega tal cual: la firma es de los bytes recibidos.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: WEBHOOK_MAX_BYTES },
    (_request, body, done) => done(null, body),
  );

  app.post(
    "/webhook",
    {
      bodyLimit: WEBHOOK_MAX_BYTES,
      config: { rateLimit: { max: WEBHOOK_RATE_PER_MINUTE, timeWindow: MINUTE_MS } },
      schema: { hide: true },
      // Antes de leer el cuerpo, para no aceptar 5 MB de quien no trae firma.
      preParsing: async (request, _reply, payload) => {
        signatureOf(request);
        return payload;
      },
    },
    async (request, reply) => {
      const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const expected = createHmac("sha256", secret).update(body).digest();
      if (!timingSafeEqual(expected, signatureOf(request))) throw new HttpError(401);

      const event = request.headers["x-github-event"];
      let filter: WatchFilter | undefined;
      try {
        filter = affected(event, body.toString("utf8"));
      } catch (error) {
        if (error instanceof GithubError) throw new HttpError(400);
        throw error;
      }
      request.log.info({ event, used: filter !== undefined }, "aviso de github");
      if (filter !== undefined) {
        let timer: NodeJS.Timeout | undefined;
        const limit = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, ANSWER_MS);
        });
        await Promise.race([check(filter), limit]);
        clearTimeout(timer);
      }
      return reply.status(204).send();
    },
  );
};
