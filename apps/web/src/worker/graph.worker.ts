/**
 * Web Worker del grafo (ADR-022, L3–L4): valida, indexa y calcula el layout fuera del hilo
 * principal. Solo recibe mensajes de la página que lo crea (mismo origen); la lógica está en
 * `service.ts`, que se prueba sin worker.
 */
import type { WorkerRequest } from "./protocol.ts";
import { createLocalService, handleRequest } from "./service.ts";

const service = createLocalService();

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  void handleRequest(service, event.data).then((response) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worker: sin targetOrigin
    self.postMessage(response);
  });
});
