/**
 * Abrir un archivo o un ejemplo desde una pantalla que no es la del visor (ADR-074): se apunta aquí, se va a `/` y el
 * visor lo abre al montarse. Solo en memoria: un archivo no va en la URL ni en el historial.
 */
import type { OpenActions } from "../components/Welcome.tsx";

export type OpenRequest = (actions: OpenActions) => void;

let pending: OpenRequest | undefined;

export function requestOpen(request: OpenRequest): void {
  pending = request;
}

export function pendingOpen(): OpenRequest | undefined {
  return pending;
}

export function clearPendingOpen(): void {
  pending = undefined;
}
