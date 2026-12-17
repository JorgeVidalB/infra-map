/**
 * Pide un grafo al worker de la API por un `MessagePort` (ADR-034, D7). La respuesta es otro
 * mensaje no confiable: se valida su forma antes de usarla.
 */
import type { ApiErrorCode, GraphPortRequest, GraphPortResponse } from "../api/protocol.ts";
import { API_ERROR_MESSAGES } from "../api/protocol.ts";

/** Más que el plazo de la petición en el worker de la API: si no responde, no se espera siempre. */
export const PORT_TIMEOUT_MS = 45_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === "string" && Object.hasOwn(API_ERROR_MESSAGES, value);
}

export function parseGraphPortResponse(data: unknown): GraphPortResponse | undefined {
  if (!isRecord(data)) return undefined;
  if (data.ok === true && typeof data.value === "string") return { ok: true, value: data.value };
  if (data.ok === false && isErrorCode(data.error)) return { ok: false, error: data.error };
  return undefined;
}

export function requestGraph(
  port: MessagePort,
  workspaceId: string,
  projectId: string,
  timeoutMs = PORT_TIMEOUT_MS,
): Promise<GraphPortResponse> {
  return new Promise((resolve) => {
    const finish = (response: GraphPortResponse) => {
      clearTimeout(timer);
      port.close();
      resolve(response);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "timeout" }), timeoutMs);
    port.addEventListener(
      "message",
      (event: MessageEvent<unknown>) =>
        finish(parseGraphPortResponse(event.data) ?? { ok: false, error: "bad_response" }),
      { once: true },
    );
    port.start();
    const request: GraphPortRequest = { workspaceId, projectId };
    port.postMessage(request);
  });
}
