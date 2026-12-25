/**
 * Worker de la web (ADR-052, N3; ADR-058): sirve los archivos y reenvía `/api` a la API, en el mismo
 * origen. Así la cookie de sesión es de la propia web y no hace falta CORS.
 *
 * Wrangler lo empaqueta tal cual en el job de deploy: sin dependencias.
 */

import { CLIENT_IP_HEADER, GATEWAY_HEADER } from "./headers.ts";

/** Algo más que el plazo de la API, para que responda ella. */
const TIMEOUT_MS = 35_000;

const API_PREFIX = "/api";
/** Solo la API pública: ni `/health` ni `/ready`, ni las rutas de los análisis y las tareas. */
const PUBLIC_PATH = /^\/api\/v1\/(?!(?:jobs|tasks)(?:\/|$))/;

/** Lo que puede fingir quien llama sobre su origen: no pasa. */
const DROPPED_HEADERS = [GATEWAY_HEADER, CLIENT_IP_HEADER, "forwarded", "x-forwarded-for"];

export interface Env {
  readonly ASSETS: { readonly fetch: (request: Request) => Promise<Response> };
  /** Dominio propio de este entorno. En otro (`workers.dev`, previews) no hay API. */
  readonly PUBLIC_HOST?: string | undefined;
  /** Origen de Cloud Run. Secreto del Worker: así un deploy no lo borra. */
  readonly API_ORIGIN?: string | undefined;
  readonly API_GATEWAY_KEY?: string | undefined;
}

function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
}

async function forward(request: Request, url: URL, origin: string, key: string): Promise<Response> {
  const target = new URL(origin);
  target.pathname = url.pathname.slice(API_PREFIX.length);
  target.search = url.search;

  const headers = new Headers(request.headers);
  for (const name of DROPPED_HEADERS) headers.delete(name);
  headers.set(GATEWAY_HEADER, key);
  // Lo pone Cloudflare; quien llama no puede cambiarlo.
  const ip = request.headers.get("cf-connecting-ip");
  if (ip !== null) headers.set(CLIENT_IP_HEADER, ip);

  try {
    return await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      // Las redirecciones (la vuelta de GitHub) son para el navegador.
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Sin detalles: el error citaría la dirección de la API.
    return jsonError(502, "bad_gateway");
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { API_ORIGIN, API_GATEWAY_KEY, PUBLIC_HOST } = env;
    const isApi = url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`);
    // Sin API configurada, la web es solo el visor: `/api` responde con la página, como un archivo
    // que no existe.
    if (!isApi || !API_ORIGIN || !API_GATEWAY_KEY || url.hostname !== PUBLIC_HOST) {
      return env.ASSETS.fetch(request);
    }
    if (!PUBLIC_PATH.test(url.pathname)) return jsonError(404, "not_found");
    return forward(request, url, API_ORIGIN, API_GATEWAY_KEY);
  },
};
