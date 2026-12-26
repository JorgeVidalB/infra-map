/**
 * Solo para tests: una API falsa en `fetch` y un dispositivo falso en `navigator.credentials`. La
 * API de verdad se prueba en `apps/api`; aquí solo importa qué pide la web y qué hace después.
 */
import { vi } from "vitest";

export type Routes = Record<string, unknown>;

/** El análisis del que sale cualquier grafo de la API falsa. */
export const ANALYSIS_ID = "cccccccc-0000-4000-8000-000000000003";

export interface Failure {
  status: number;
  error?: string;
}

export function failure(status: number, error = "x"): Failure {
  return { status, error };
}

function isFailure(value: unknown): value is Failure {
  return typeof value === "object" && value !== null && "status" in value;
}

/**
 * Responde según `"MÉTODO /ruta"`: `undefined` como valor es un 204, y un texto va tal cual. Las
 * rutas se pueden cambiar durante el test. Devuelve las llamadas hechas.
 */
export function stubApi(routes: Routes) {
  const calls: { route: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (url, init) => {
      const route = `${init?.method ?? "GET"} ${String(url).replace("/api/v1", "")}`;
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ route, body });
      const headers = {
        "content-type": "application/json",
        ...(route.endsWith("/graph") ? { etag: `W/"${ANALYSIS_ID}"` } : {}),
      };
      if (!(route in routes))
        return new Response('{"error":"not_found"}', { status: 404, headers });
      const value = routes[route];
      if (value === undefined) return new Response(null, { status: 204 });
      if (isFailure(value)) {
        const { status, error } = value;
        return new Response(JSON.stringify({ error }), { status, headers });
      }
      return new Response(typeof value === "string" ? value : JSON.stringify(value), { headers });
    }),
  );
  return calls;
}

/** Un navegador con llaves de acceso; con `cancel`, la persona cierra el aviso. */
export function stubPasskeys({ cancel = false } = {}) {
  class FakeCredential {
    static parseCreationOptionsFromJSON = (options: unknown) => options;
    static parseRequestOptionsFromJSON = (options: unknown) => options;
    toJSON() {
      return { id: "llave" };
    }
  }
  const ask = async () => {
    if (cancel) throw new DOMException("x", "NotAllowedError");
    return new FakeCredential();
  };
  vi.stubGlobal("PublicKeyCredential", FakeCredential);
  Object.defineProperty(navigator, "credentials", {
    configurable: true,
    value: { create: ask, get: ask },
  });
}
