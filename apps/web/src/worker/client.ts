/**
 * Cliente del Web Worker del grafo (ADR-022, L4): `postMessage` con un id por petición, sin
 * dependencias. Vite emite el worker como un archivo propio del mismo origen (no `blob:`), así que
 * la CSP no cambia: sin `worker-src`, se aplica `script-src 'self'` (L9).
 */
import {
  failure,
  type GraphService,
  type WorkerRequestBody,
  type WorkerResponse,
} from "./protocol.ts";

export function createWorkerService(): GraphService {
  const worker = new Worker(new URL("./graph.worker.ts", import.meta.url), {
    type: "module",
    name: "infra-map-graph",
  });
  const pending = new Map<number, (response: WorkerResponse) => void>();
  let nextId = 0;

  /** Resuelve todas las peticiones pendientes con `error` (worker roto o terminado). */
  const failAll = () => {
    for (const [id, resolve] of pending) resolve({ id, type: "error" });
    pending.clear();
  };

  worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
    const resolve = pending.get(event.data.id);
    pending.delete(event.data.id);
    resolve?.(event.data);
  });
  // Si el worker no carga (por ejemplo, la CSP lo bloquea) o falla, nadie se queda esperando.
  worker.addEventListener("error", failAll);
  worker.addEventListener("messageerror", failAll);

  const request = (body: WorkerRequestBody) =>
    new Promise<WorkerResponse>((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker: sin targetOrigin
      worker.postMessage({ ...body, id });
    });

  return {
    load: async (source) => {
      const response = await request({ type: "load", source });
      return response.type === "load" ? response.result : failure("no se pudo validar el archivo");
    },
    view: async (viewId) => {
      const response = await request({ type: "view", viewId });
      return response.type === "view" ? response.view : undefined;
    },
    node: async (nodeId, lens) => {
      const response = await request({
        type: "node",
        nodeId,
        ...(lens === undefined ? {} : { lens }),
      });
      return response.type === "node" ? response.node : undefined;
    },
    compare: async (source) => {
      const response = await request({ type: "compare", source });
      return response.type === "compare"
        ? response.result
        : { ok: false, message: "no se pudieron leer los mapas" };
    },
    dispose: () => {
      worker.terminate();
      failAll();
    },
  };
}
