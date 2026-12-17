/**
 * Solo para tests: el cliente de la API sobre un "worker" en el propio hilo (jsdom no tiene Web
 * Workers). Usa la sesión y el manejador reales; solo `fetch` es falso.
 */
import { createApiClient, type ApiClient } from "./client.ts";
import { handleApiRequest, parseApiRequest } from "./handler.ts";
import { createApiSession } from "./session.ts";

export const TEST_ORIGIN = "https://api.example.com";

export function inThreadApiClient(fetchImpl: typeof fetch): ApiClient {
  const session = createApiSession({ origin: TEST_ORIGIN, fetch: fetchImpl });
  const target = new EventTarget();
  const worker = {
    addEventListener: target.addEventListener.bind(target),
    postMessage: (data: unknown) => {
      const request = parseApiRequest(data);
      if (!request) return;
      void handleApiRequest(session, request).then((response) => {
        target.dispatchEvent(new MessageEvent("message", { data: response }));
      });
    },
  } as Pick<Worker, "postMessage" | "addEventListener">;
  return createApiClient(worker);
}
