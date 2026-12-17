/**
 * Mensajes del worker de la API (ADR-034, D7): validación de su forma y respuesta. Sin worker, para
 * probarlo en el propio hilo. Ningún mensaje devuelve el token.
 */
import { isUuid } from "./ids.ts";
import type { ApiSession } from "./session.ts";
import type { ApiRequest, ApiResponse, GraphPortRequest, GraphPortResponse } from "./protocol.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Valida un mensaje del hilo principal. `undefined` si no es una petición conocida. */
export function parseApiRequest(data: unknown): ApiRequest | undefined {
  if (!isRecord(data) || !Number.isSafeInteger(data.id)) return undefined;
  const id = data.id as number;
  // El formato exacto del token lo comprueba la sesión; aquí solo se acota el tamaño.
  if (data.type === "auth" && typeof data.token === "string" && data.token.length <= 64) {
    return { id, type: "auth", token: data.token };
  }
  if (data.type === "signOut") return { id, type: "signOut" };
  if (data.type === "projects" && isUuid(data.workspaceId)) {
    return { id, type: "projects", workspaceId: data.workspaceId };
  }
  if (data.type === "connect" && data.port instanceof MessagePort) {
    return { id, type: "connect", port: data.port };
  }
  return undefined;
}

export function parseGraphPortRequest(data: unknown): GraphPortRequest | undefined {
  if (!isRecord(data) || !isUuid(data.workspaceId) || !isUuid(data.projectId)) return undefined;
  return { workspaceId: data.workspaceId, projectId: data.projectId };
}

/**
 * Atiende un puerto del worker del grafo: una sola petición de grafo y se cierra. Un mensaje con
 * otra forma cierra el puerto sin responder.
 */
export function servePort(session: ApiSession, port: MessagePort): void {
  port.addEventListener(
    "message",
    (event: MessageEvent<unknown>) => {
      const request = parseGraphPortRequest(event.data);
      if (!request) {
        port.close();
        return;
      }
      void session
        .fetchGraph(request.workspaceId, request.projectId)
        .catch((): GraphPortResponse => ({ ok: false, error: "network" }))
        .then((response: GraphPortResponse) => {
          port.postMessage(response);
          port.close();
        });
    },
    { once: true },
  );
  port.start();
}

/** Responde un mensaje del hilo principal. Nunca lanza. */
export async function handleApiRequest(
  session: ApiSession,
  request: ApiRequest,
): Promise<ApiResponse> {
  try {
    switch (request.type) {
      case "auth":
        return { id: request.id, type: "auth", ok: session.setToken(request.token) };
      case "signOut":
        session.signOut();
        return { id: request.id, type: "signOut" };
      case "projects":
        return {
          id: request.id,
          type: "projects",
          result: await session.listProjects(request.workspaceId),
        };
      case "connect":
        servePort(session, request.port);
        return { id: request.id, type: "connect" };
    }
  } catch {
    return { id: request.id, type: "error" };
  }
}
