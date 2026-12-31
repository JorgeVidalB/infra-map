import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { looksLikeSecret } from "@infra-map/override/secrets";

import type { Db } from "../db/database.ts";
import {
  createDelivery,
  deleteDelivery,
  listDeliveries,
  previewDelivery,
  readDelivery,
} from "../db/deliveries.ts";
import type { DeliveryTexts } from "../domain/delivery.ts";
import { DomainError } from "../domain/errors.ts";
import { HttpError } from "../http-error.ts";
import { personOf } from "./identity.ts";
import {
  CreateDeliveryBody,
  Delivery,
  DeliveryList,
  DeliveryParams,
  DeliveryPreview,
  DeliveryWithContent,
  NoContent,
  ProjectParams,
} from "./schemas.ts";

// Informe de entrega (ADR-065, C5–C8). Lo prepara un dueño; lo leen todos los miembros, y ningún token.

export interface DeliveryRoutesOptions {
  readonly db: Db;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

/** Va a un cliente: ni claves en el texto ni usuario y contraseña en una dirección. */
function assertClean({ intro, sites, support, warranty, urgentReason }: DeliveryTexts): void {
  if ([intro, support, warranty, urgentReason, ...sites].some(looksLikeSecret)) {
    throw new DomainError("contains_secret");
  }
  for (const site of sites) {
    const url = URL.parse(site);
    if (url === null) throw new HttpError(400);
    if (url.username !== "" || url.password !== "") throw new DomainError("contains_secret");
  }
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const deliveryRoutes: FastifyPluginAsyncTypebox<DeliveryRoutesOptions> = async (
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
    "/projects/:projectId/deliveries",
    {
      config: READ,
      schema: {
        summary: "Lista las entregas del proyecto, de la última a la primera",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: DeliveryList },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      return { items: await listDeliveries(db, workspaceId, request.params.projectId) };
    },
  );

  app.get(
    "/projects/:projectId/deliveries/preview",
    {
      config: MANAGE,
      schema: {
        summary:
          "Lo que diría del proyecto una entrega hecha ahora, y qué cambió desde las guardadas; no guarda nada",
        description: "404 si el proyecto todavía no tiene mapa.",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: DeliveryPreview },
      },
    },
    async (request) => previewDelivery(db, personOf(request).workspaceId, request.params.projectId),
  );

  app.get(
    "/projects/:projectId/deliveries/:deliveryId",
    {
      config: READ,
      schema: {
        summary: "Lee una entrega, tal como se guardó",
        security: SECURITY,
        params: DeliveryParams,
        response: { 200: DeliveryWithContent },
      },
    },
    async (request) => {
      const { projectId, deliveryId } = request.params;
      return readDelivery(db, personOf(request).workspaceId, projectId, deliveryId);
    },
  );

  app.post(
    "/projects/:projectId/deliveries",
    {
      config: MANAGE,
      schema: {
        summary: "Guarda una entrega nueva, que ya no cambia",
        description:
          "Con `sinceId`, dice qué cambió desde esa entrega; 404 si ya no está. " +
          "409 `map_outdated` si hay un mapa más nuevo que el revisado y `quota_exceeded` si no caben más. " +
          "422 `reason_required` si hay problemas urgentes, del mapa o de la última revisión cerrada, y no se dice por qué se entrega, y " +
          "`contains_secret` si el texto lleva una clave.",
        security: SECURITY,
        params: ProjectParams,
        body: CreateDeliveryBody,
        response: { 201: Delivery },
      },
    },
    async (request, reply) => {
      const person = personOf(request);
      if (looksLikeSecret(request.body.projectName)) throw new DomainError("contains_secret");
      assertClean(request.body.texts);
      reply.status(201);
      return createDelivery(db, person, request.params.projectId, request.body);
    },
  );

  app.delete(
    "/projects/:projectId/deliveries/:deliveryId",
    {
      config: MANAGE,
      schema: {
        summary: "Borra una entrega; no se puede deshacer y su número no se repite",
        security: SECURITY,
        params: DeliveryParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { projectId, deliveryId } = request.params;
      await deleteDelivery(db, personOf(request).workspaceId, projectId, deliveryId);
      return reply.status(204).send(null);
    },
  );
};
