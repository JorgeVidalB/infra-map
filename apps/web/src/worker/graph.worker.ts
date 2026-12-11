/**
 * Web Worker del grafo (ADR-022, L3–L4): valida, indexa y calcula el layout fuera del hilo
 * principal. La lógica está en `service.ts`, que se prueba sin worker.
 *
 * Un worker dedicado solo recibe mensajes de la página que lo crea, y llegan con `origin` vacío.
 * Aun así se comprueban el origen y la forma del mensaje antes de usarlo (defensa en profundidad,
 * ADR-009).
 */
import { createLocalService, handleRequest, isTrustedOrigin, parseRequest } from "./service.ts";

const service = createLocalService();

self.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (!isTrustedOrigin(event.origin, self.location.origin)) return;
  const request = parseRequest(event.data);
  if (!request) return;
  void handleRequest(service, request).then((response) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker: sin targetOrigin
    self.postMessage(response);
  });
});
