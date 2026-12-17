/**
 * Worker de la API (ADR-034, D2): guarda el token en memoria y hace las peticiones. La lógica está
 * en `session.ts` y `handler.ts`, que se prueban sin worker. Como en el worker del grafo, se
 * comprueban el origen y la forma de cada mensaje (ADR-009).
 */
import { isTrustedOrigin } from "../worker/origin.ts";
import { API_ORIGIN } from "./config.ts";
import { handleApiRequest, parseApiRequest } from "./handler.ts";
import { createApiSession } from "./session.ts";

const session = API_ORIGIN === undefined ? undefined : createApiSession({ origin: API_ORIGIN });

self.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (!session || !isTrustedOrigin(event.origin, self.location.origin)) return;
  const request = parseApiRequest(event.data);
  if (!request) return;
  void handleApiRequest(session, request).then((response) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker: sin targetOrigin
    self.postMessage(response);
  });
});
