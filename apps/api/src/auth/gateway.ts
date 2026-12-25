import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

import type { FastifyRequest } from "fastify";

// Única entrada (ADR-058, P2): en internet, la API solo atiende al Worker de la web, que manda una clave
// y la IP de quien la visita. Son las de `apps/edge/src/headers.ts`.
export const GATEWAY_HEADER = "x-infra-map-gateway";
export const CLIENT_IP_HEADER = "x-infra-map-client-ip";

declare module "fastify" {
  interface FastifyRequest {
    /** IP que dice el Worker, ya con su clave comprobada; vacía si la petición es directa. */
    gatewayIp: string;
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Comprueba la clave en tiempo constante. Con varias válidas se cambia sin parar el servicio. */
export function gatewayCheck(keys: readonly string[]): (request: FastifyRequest) => boolean {
  const known = keys.map(digest);
  return (request) => {
    const sent = request.headers[GATEWAY_HEADER];
    if (typeof sent !== "string") return false;
    const hash = digest(sent);
    // Se comparan todas, para no decir con el tiempo cuál era.
    return known.filter((key) => timingSafeEqual(key, hash)).length > 0;
  };
}

/** La IP del visitante. Solo se llama tras comprobar la clave: sin ella, cualquiera la inventaría. */
export function forwardedIp(request: FastifyRequest): string {
  const ip = request.headers[CLIENT_IP_HEADER];
  return typeof ip === "string" && isIP(ip) !== 0 ? ip : "";
}
