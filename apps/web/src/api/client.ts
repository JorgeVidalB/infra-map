/**
 * Cliente del worker de la API en el hilo principal (ADR-034, D2 y D7). Hay uno por página: el
 * token vive en ese worker mientras la pestaña está abierta.
 *
 * El hilo principal no guarda el token: lo manda una vez y solo recuerda si hay sesión
 * (`connected`), para mostrar el formulario o la lista.
 */
import { useSyncExternalStore } from "react";
import type { ApiRequestBody, ApiResponse, ApiResult, ProjectItem } from "./protocol.ts";

export interface ApiClient {
  /** Manda el token al worker. `false` si no tiene el formato de un token de Infra Map. */
  setToken: (token: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  projects: (workspaceId: string) => Promise<ApiResult<ProjectItem[]>>;
  /**
   * Puerto para el worker del grafo: por él pide un grafo y recibe el texto sin pasar por este
   * hilo. Cada puerto sirve una sola petición.
   */
  graphPort: () => MessagePort;
  isConnected: () => boolean;
  /** La API rechazó el último token (401): el formulario lo dice al volver a pedirlo. */
  wasRejected: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** Crea el cliente sobre un worker (o, en los tests, sobre cualquier objeto con la misma forma). */
export function createApiClient(
  worker: Pick<Worker, "postMessage" | "addEventListener">,
): ApiClient {
  const pending = new Map<number, (response: ApiResponse) => void>();
  const listeners = new Set<() => void>();
  let nextId = 0;
  let connected = false;
  let rejected = false;

  const setConnected = (value: boolean) => {
    if (value === connected) return;
    connected = value;
    for (const listener of listeners) listener();
  };

  const failAll = () => {
    for (const [id, resolve] of pending) resolve({ id, type: "error" });
    pending.clear();
    setConnected(false);
  };

  worker.addEventListener("message", (event: MessageEvent<ApiResponse>) => {
    const resolve = pending.get(event.data.id);
    pending.delete(event.data.id);
    resolve?.(event.data);
  });
  worker.addEventListener("error", failAll);
  worker.addEventListener("messageerror", failAll);

  const request = (body: ApiRequestBody, transfer: Transferable[] = []) =>
    new Promise<ApiResponse>((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      worker.postMessage({ ...body, id }, transfer);
    });

  return {
    setToken: async (token) => {
      const response = await request({ type: "auth", token });
      const ok = response.type === "auth" && response.ok;
      rejected = false;
      setConnected(ok);
      return ok;
    },
    signOut: async () => {
      setConnected(false);
      await request({ type: "signOut" });
    },
    projects: async (workspaceId) => {
      const response = await request({ type: "projects", workspaceId });
      if (response.type !== "projects") return { ok: false, error: "network" };
      // Un token rechazado se borra en el worker: aquí se vuelve a pedir.
      const { result } = response;
      if (!result.ok && (result.error === "unauthorized" || result.error === "no_token")) {
        rejected = result.error === "unauthorized";
        setConnected(false);
      }
      return result;
    },
    graphPort: () => {
      const channel = new MessageChannel();
      void request({ type: "connect", port: channel.port1 }, [channel.port1]);
      return channel.port2;
    },
    isConnected: () => connected,
    wasRejected: () => rejected,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let shared: ApiClient | undefined;

/** El cliente de la página, creado la primera vez que se pide. */
export function getApiClient(): ApiClient {
  shared ??= createApiClient(
    new Worker(new URL("./api.worker.ts", import.meta.url), {
      type: "module",
      name: "infra-map-api",
    }),
  );
  return shared;
}

/** Si el worker de la API tiene un token aceptado (para elegir entre formulario y contenido). */
export function useApiConnected(client: ApiClient): boolean {
  return useSyncExternalStore(client.subscribe, client.isConnected);
}
