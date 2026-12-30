import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import type { ReviewDraft } from "@infra-map/graph-schema/review-report";
import { looksLikeSecret } from "@infra-map/override/secrets";

import type { Db } from "../db/database.ts";
import {
  closeReview,
  deleteReview,
  listReviews,
  readReview,
  readReviewDraft,
  saveReviewDraft,
} from "../db/reviews.ts";
import { DomainError } from "../domain/errors.ts";
import { personOf } from "./identity.ts";
import {
  CloseReviewBody,
  NoContent,
  ProjectParams,
  Review,
  ReviewDraftSaved,
  ReviewDraftView,
  ReviewList,
  ReviewParams,
  ReviewWithContent,
  SaveReviewDraftBody,
} from "./schemas.ts";

// Informe de revisión (ADR-068). Lo prepara un dueño; los informes cerrados los leen todos los miembros, y
// ningún token.

export interface ReviewRoutesOptions {
  readonly db: Db;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

/** Va a un cliente: ninguna clave en lo que escribe la persona. */
function assertClean({ projectName, conclusion, findings, checked }: ReviewDraft): void {
  const texts = [
    projectName,
    conclusion,
    ...findings.flatMap((item) => [
      item.title,
      item.why,
      item.evidence,
      item.todo,
      item.discardReason,
    ]),
    ...checked.flatMap(({ topic, how }) => [topic, how]),
  ];
  if (texts.some(looksLikeSecret)) throw new DomainError("contains_secret");
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const reviewRoutes: FastifyPluginAsyncTypebox<ReviewRoutesOptions> = async (
  app,
  { db, rateLimit },
) => {
  const READ = {
    permission: "read",
    rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS },
  } as const;
  const MANAGE = {
    permission: "manage",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.addHook("onRequest", async (_request, reply) => {
    reply.header("cache-control", "no-store");
  });

  app.get(
    "/projects/:projectId/reviews",
    {
      config: READ,
      schema: {
        summary: "Lista los informes de revisión del proyecto, del último al primero",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: ReviewList },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      return { items: await listReviews(db, workspaceId, request.params.projectId) };
    },
  );

  app.get(
    "/projects/:projectId/reviews/draft",
    {
      config: MANAGE,
      schema: {
        summary: "El borrador del informe y lo que dice el último mapa",
        description: "404 si el proyecto todavía no tiene mapa.",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: ReviewDraftView },
      },
    },
    async (request) => readReviewDraft(db, personOf(request).workspaceId, request.params.projectId),
  );

  app.put(
    "/projects/:projectId/reviews/draft",
    {
      config: MANAGE,
      schema: {
        summary: "Guarda el borrador; puede estar a medias",
        description:
          "`revision` es la que se leyó, o 0 si no había borrador. 409 `draft_changed` si ya hay otra y " +
          "422 `contains_secret` si el texto lleva una clave.",
        security: SECURITY,
        params: ProjectParams,
        body: SaveReviewDraftBody,
        response: { 200: ReviewDraftSaved },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      assertClean(request.body.content);
      return saveReviewDraft(db, workspaceId, request.params.projectId, request.body);
    },
  );

  app.get(
    "/projects/:projectId/reviews/:reviewId",
    {
      config: READ,
      schema: {
        summary: "Lee un informe de revisión, tal como se cerró",
        security: SECURITY,
        params: ReviewParams,
        response: { 200: ReviewWithContent },
      },
    },
    async (request) => {
      const { projectId, reviewId } = request.params;
      return readReview(db, personOf(request).workspaceId, projectId, reviewId);
    },
  );

  app.post(
    "/projects/:projectId/reviews",
    {
      config: MANAGE,
      schema: {
        summary: "Cierra el borrador guardado en un informe que ya no cambia",
        description:
          "409 `map_outdated` si hay un mapa más nuevo que el revisado, `draft_changed` si el borrador es " +
          "otro y `quota_exceeded` si no caben más. 422 `review_incomplete` si falta algo por rellenar.",
        security: SECURITY,
        params: ProjectParams,
        body: CloseReviewBody,
        response: { 201: Review },
      },
    },
    async (request, reply) => {
      reply.status(201);
      return closeReview(db, personOf(request), request.params.projectId, request.body);
    },
  );

  app.delete(
    "/projects/:projectId/reviews/:reviewId",
    {
      config: MANAGE,
      schema: {
        summary: "Borra un informe de revisión; no se puede deshacer y su número no se repite",
        security: SECURITY,
        params: ReviewParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { projectId, reviewId } = request.params;
      await deleteReview(db, personOf(request).workspaceId, projectId, reviewId);
      return reply.status(204).send(null);
    },
  );
};
