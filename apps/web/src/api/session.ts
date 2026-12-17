/**
 * Sesión con la API (ADR-034): la lógica del worker de la API, sin worker, para probarla con un
 * `fetch` falso.
 *
 * - El token se guarda solo aquí, en memoria (D1). Un 401 lo borra.
 * - Cada petición: sin redirecciones, sin cookies, sin referrer, sin la caché HTTP del navegador y
 *   con un plazo (D2). La respuesta se lee con un límite de bytes.
 * - La respuesta es no confiable: los errores son códigos fijos (D8) y la lista de proyectos se
 *   sanea antes de salir del worker. El texto del grafo lo valida el worker del grafo.
 * - Caché del último grafo con su ETag (D9): si no ha cambiado (304), no se vuelve a descargar.
 */
import { isUuid } from "./ids.ts";
import type { ApiErrorCode, ApiResult, ProjectItem } from "./protocol.ts";

const TOKEN = /^im_[A-Za-z0-9_-]{43}$/;
/** El mismo límite que `DEFAULT_MAX_BYTES` del contrato (un test lo comprueba). */
export const GRAPH_MAX_BYTES = 50 * 1024 * 1024;
export const PROJECTS_MAX_BYTES = 256 * 1024;
export const REQUEST_TIMEOUT_MS = 30_000;
const PROJECTS_MAX = 200;
const NAME_MAX = 100;
// oxlint-disable-next-line no-control-regex -- se buscan justo los caracteres de control
const CONTROL = /\p{Cc}/u;

export interface ApiSession {
  /** Guarda el token si tiene el formato de uno de Infra Map. No llama a la API. */
  setToken: (token: string) => boolean;
  signOut: () => void;
  listProjects: (workspaceId: string) => Promise<ApiResult<ProjectItem[]>>;
  fetchGraph: (workspaceId: string, projectId: string) => Promise<ApiResult<string>>;
}

interface SessionOptions {
  origin: string;
  fetch?: typeof fetch | undefined;
  timeoutMs?: number | undefined;
}

type Fetched = ApiResult<{ status: number; text: string; etag: string | null }>;

export function createApiSession({
  origin,
  fetch: fetchImpl = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}: SessionOptions): ApiSession {
  let token: string | undefined;
  let cached: { key: string; etag: string; text: string } | undefined;

  const signOut = () => {
    token = undefined;
    cached = undefined;
  };

  const get = async (
    path: string,
    maxBytes: number,
    etag?: string | undefined,
  ): Promise<Fetched> => {
    if (token === undefined) return { ok: false, error: "no_token" };
    let response: Response;
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      response = await fetchImpl(`${origin}${path}`, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json",
          ...(etag === undefined ? {} : { "if-none-match": etag }),
        },
      });
    } catch (error) {
      return { ok: false, error: isTimeout(error) ? "timeout" : "network" };
    }
    const failure = errorFor(response.status);
    if (failure !== undefined) {
      await response.body?.cancel();
      if (failure === "unauthorized") signOut();
      return { ok: false, error: failure };
    }
    if (response.status === 304) {
      return { ok: true, value: { status: 304, text: "", etag: response.headers.get("etag") } };
    }
    const text = await readText(response, maxBytes);
    if (!text.ok) return text;
    return {
      ok: true,
      value: { status: response.status, text: text.value, etag: response.headers.get("etag") },
    };
  };

  return {
    setToken: (value) => {
      if (!TOKEN.test(value)) return false;
      signOut();
      token = value;
      return true;
    },
    signOut,
    listProjects: async (workspaceId) => {
      if (!isUuid(workspaceId)) return { ok: false, error: "not_found" };
      const result = await get(`/v1/workspaces/${workspaceId}/projects`, PROJECTS_MAX_BYTES);
      if (!result.ok) return result;
      const projects = result.value.status === 200 ? parseProjects(result.value.text) : undefined;
      return projects ? { ok: true, value: projects } : { ok: false, error: "bad_response" };
    },
    fetchGraph: async (workspaceId, projectId) => {
      if (!isUuid(workspaceId) || !isUuid(projectId)) return { ok: false, error: "not_found" };
      const key = `${workspaceId}/${projectId}`;
      const previous = cached?.key === key ? cached : undefined;
      const path = `/v1/workspaces/${workspaceId}/projects/${projectId}/graph`;
      const result = await get(path, GRAPH_MAX_BYTES, previous?.etag);
      if (!result.ok) return result;
      const { status, text, etag } = result.value;
      if (status === 304) {
        return previous ? { ok: true, value: previous.text } : { ok: false, error: "bad_response" };
      }
      if (status !== 200) return { ok: false, error: "bad_response" };
      // Solo se guarda el último grafo: la memoria queda acotada a uno.
      cached = etag !== null && /^"[0-9a-f-]{36}"$/.test(etag) ? { key, etag, text } : undefined;
      return { ok: true, value: text };
    },
  };
}

function errorFor(status: number): ApiErrorCode | undefined {
  if (status === 200 || status === 304) return undefined;
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "bad_response";
}

/** Lee el cuerpo hasta `maxBytes`; si es mayor, corta la descarga. */
async function readText(response: Response, maxBytes: number): Promise<ApiResult<string>> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel();
    return { ok: false, error: "too_large" };
  }
  if (response.body === null) return { ok: true, value: "" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    // Salir del bucle cancela el stream: no se descarga el resto.
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxBytes) return { ok: false, error: "too_large" };
      chunks.push(chunk);
    }
  } catch (error) {
    return { ok: false, error: isTimeout(error) ? "timeout" : "network" };
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, value: new TextDecoder().decode(bytes) };
}

/** Lista de proyectos saneada, o `undefined` si la respuesta no tiene la forma esperada. */
export function parseProjects(text: string): ProjectItem[] | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const items = isRecord(data) ? data.items : undefined;
  if (!Array.isArray(items) || items.length > PROJECTS_MAX) return undefined;
  const projects: ProjectItem[] = [];
  for (const item of items) {
    if (!isRecord(item)) return undefined;
    const { id, name } = item;
    if (!isUuid(id) || typeof name !== "string") return undefined;
    if (name.length === 0 || name.length > NAME_MAX || CONTROL.test(name)) return undefined;
    projects.push({ id, name });
  }
  return projects;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** El plazo de `AbortSignal.timeout` aborta con un `DOMException` llamado `TimeoutError`. */
function isTimeout(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "name" in error && error.name === "TimeoutError"
  );
}
