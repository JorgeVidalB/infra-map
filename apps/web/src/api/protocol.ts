/**
 * Protocolo del worker de la API (ADR-034, D2 y D7).
 *
 * El worker de la API vive mientras la página está abierta y es el único que conoce el token: lo
 * recibe una vez (`auth`) y nunca lo devuelve. El hilo principal le pide la lista de proyectos; los
 * grafos los pide el worker del grafo por un `MessagePort` propio, así el grafo no pasa por el hilo
 * principal (ADR-022).
 */

/** Errores con mensaje fijo (D8): nunca se cita la respuesta de la API ni el token. */
export type ApiErrorCode =
  | "no_token"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "server"
  | "network"
  | "timeout"
  | "too_large"
  | "bad_response";

export const API_ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  no_token: "falta el token de lectura",
  unauthorized: "el token no es válido o ha caducado",
  forbidden: "el token no tiene permiso de lectura",
  not_found: "no existe o no es de este workspace",
  rate_limited: "demasiadas peticiones; prueba de nuevo en un minuto",
  server: "la API ha fallado; prueba más tarde",
  network: "no se pudo conectar con la API",
  timeout: "la API tardó demasiado en responder",
  too_large: "la respuesta de la API es demasiado grande",
  bad_response: "la API respondió algo inesperado",
};

/** Proyecto de la lista, ya saneado: id UUID y nombre como texto. */
export interface ProjectItem {
  id: string;
  name: string;
}

export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: ApiErrorCode };

export type ApiRequestBody =
  | { type: "auth"; token: string }
  | { type: "signOut" }
  | { type: "projects"; workspaceId: string }
  /** Conecta un puerto por el que el worker del grafo pedirá un grafo. */
  | { type: "connect"; port: MessagePort };

export type ApiRequest = ApiRequestBody & { id: number };

export type ApiResponse = (
  | { type: "auth"; ok: boolean }
  | { type: "signOut" }
  | { type: "projects"; result: ApiResult<ProjectItem[]> }
  | { type: "connect" }
  | { type: "error" }
) & { id: number };

/** Petición del worker del grafo por su puerto, y respuesta (el texto del grafo, sin validar). */
export interface GraphPortRequest {
  workspaceId: string;
  projectId: string;
}

export type GraphPortResponse = ApiResult<string>;
