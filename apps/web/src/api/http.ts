/**
 * Peticiones a la API en el mismo origen de la web (ADR-053, L8), bajo `/api`. Las usan el hilo
 * principal y el worker del grafo.
 *
 * - La sesión va en una cookie `HttpOnly`: este código no la ve ni la guarda.
 * - Cada petición: sin redirecciones, sin la caché del navegador y con un plazo. La respuesta se
 *   lee con un límite de bytes y es no confiable: de un error solo sale un código conocido.
 */
import { failed, type ApiErrorCode, type ApiResult } from "./errors.ts";
import { isUuid } from "./ids.ts";

const API_PATH = "/api/v1";
/** El mismo límite que `DEFAULT_MAX_BYTES` del contrato (un test lo comprueba). */
export const GRAPH_MAX_BYTES = 50 * 1024 * 1024;
export const JSON_MAX_BYTES = 256 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

/** Códigos que la API manda en `{ "error": … }` y la web explica aparte. */
const DOMAIN_CODES = [
  "already_exists",
  "quota_exceeded",
  "last_owner",
  "last_passkey",
  "recent_login_required",
  "editing_disabled",
  "proposal_open",
  "map_outdated",
  "invalid_edit",
  "invalid_file",
  "no_changes",
  "nothing_to_fix",
  "fix_busy",
  "invalid_piece",
  "folder_taken",
  "js_workspace",
  "contains_secret",
  "not_a_member",
  "pull_not_found",
  "repository_not_empty",
  "draft_changed",
  "review_incomplete",
] as const;

export interface ApiRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  maxBytes?: number;
  timeoutMs?: number;
  /** Mira las cabeceras de una respuesta correcta. */
  onHeaders?: (headers: Headers) => void;
}

/** Hace la petición y devuelve el texto de la respuesta (vacío con un 204). */
export async function apiText(
  path: string,
  {
    method = "GET",
    body,
    maxBytes = JSON_MAX_BYTES,
    timeoutMs = REQUEST_TIMEOUT_MS,
    onHeaders,
  }: ApiRequest = {},
): Promise<ApiResult<string>> {
  try {
    const response = await fetch(`${API_PATH}${path}`, {
      method,
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return { ok: true, value: "" };
    // Sin API detrás, el alojamiento de la web responde con su página (o un 405).
    if (!isJson(response)) {
      await response.body?.cancel();
      return failed(response.status >= 500 ? "server" : "unavailable");
    }
    const text = await readText(response, response.ok ? maxBytes : JSON_MAX_BYTES);
    if (response.ok) onHeaders?.(response.headers);
    if (response.ok || !text.ok) return text;
    return failed(errorFor(response.status, text.value));
  } catch (error) {
    return failed(isTimeout(error) ? "timeout" : "network");
  }
}

/** Como `apiText`, con el JSON ya comprobado por `parse` (`undefined` si no tiene la forma). */
export async function apiJson<T>(
  path: string,
  parse: (data: unknown) => T | undefined,
  request?: ApiRequest,
): Promise<ApiResult<T>> {
  const text = await apiText(path, request);
  if (!text.ok) return text;
  const value = parse(parseJson(text.value));
  return value === undefined ? failed("bad_response") : { ok: true, value };
}

/** Una petición de la que solo importa si salió bien. */
export async function apiDone(path: string, request: ApiRequest): Promise<ApiResult<true>> {
  const text = await apiText(path, request);
  return text.ok ? { ok: true, value: true } : text;
}

/** Un grafo de un proyecto (sin `analysisId`, el último), sin validar, y el id de su análisis (va en el ETag): lo pide el worker del grafo (ADR-022). */
export async function fetchGraph(
  workspaceId: string,
  projectId: string,
  analysisId?: string,
): Promise<ApiResult<{ text: string; analysisId: string | undefined }>> {
  if (!isUuid(workspaceId) || !isUuid(projectId)) return failed("not_found");
  if (analysisId !== undefined && !isUuid(analysisId)) return failed("not_found");
  const saved = analysisId === undefined ? "" : `/analyses/${analysisId}`;
  let etag = "";
  const result = await apiText(`/workspaces/${workspaceId}/projects/${projectId}${saved}/graph`, {
    maxBytes: GRAPH_MAX_BYTES,
    onHeaders: (headers) => {
      etag = headers.get("etag") ?? "";
    },
  });
  if (!result.ok) return result;
  // Al comprimir, un proxy añade `W/`.
  const id = /^(?:W\/)?"(.*)"$/.exec(etag)?.[1];
  return { ok: true, value: { text: result.value, analysisId: isUuid(id) ? id : undefined } };
}

function isJson(response: Response): boolean {
  return /^application\/json\b/i.test(response.headers.get("content-type") ?? "");
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function errorFor(status: number, text: string): ApiErrorCode {
  const data = parseJson(text);
  const code = typeof data === "object" && data !== null && "error" in data ? data.error : "";
  const known = DOMAIN_CODES.find((candidate) => candidate === code);
  if (known !== undefined) return known;
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  return status >= 500 ? "server" : "bad_response";
}

/** Lee el cuerpo hasta `maxBytes`; si es mayor, corta la descarga. */
async function readText(response: Response, maxBytes: number): Promise<ApiResult<string>> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    return failed("too_large");
  }
  if (response.body === null) return { ok: true, value: "" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Salir del bucle cancela el stream: no se descarga el resto.
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxBytes) return failed("too_large");
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, value: new TextDecoder().decode(bytes) };
}

/** El plazo de `AbortSignal.timeout` aborta con un `DOMException` llamado `TimeoutError`. */
function isTimeout(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "name" in error && error.name === "TimeoutError"
  );
}
