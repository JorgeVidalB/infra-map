import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

// Lo común a las peticiones a GitHub. Solo se habla con GitHub desde esta carpeta.

export const API = "https://api.github.com";
export const API_VERSION = "2026-03-10";
const MAX_RESPONSE_CHARS = 8 * 1024 * 1024;

export class GithubError extends Error {
  override name = "GithubError";
  readonly code: "unavailable" | "rejected" | "bad_response";
  /** Estado HTTP con el que GitHub rechazó la petición. */
  readonly status: number | undefined;

  constructor(code: GithubError["code"], status?: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export const Id = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

export function parse<T extends TSchema>(schema: T, text: string): Static<T> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new GithubError("bad_response");
  }
  if (!Value.Check(schema, body)) throw new GithubError("bad_response");
  return body;
}

/** Pide `url` y devuelve el cuerpo, con los errores sin detalles: podrían citar un secreto. */
export async function githubRequest(
  fetchImpl: typeof fetch,
  url: URL,
  init: RequestInit,
): Promise<string> {
  let status: number;
  let text: string;
  try {
    const response = await fetchImpl(url, {
      ...init,
      headers: { accept: "application/json", "user-agent": "infra-map", ...init.headers },
      redirect: "error",
    });
    // Con el cupo agotado, GitHub responde 403: es temporal, no una negativa.
    const { headers } = response;
    const limited = headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0";
    status = response.status === 403 && limited ? 429 : response.status;
    text = await response.text();
  } catch {
    throw new GithubError("unavailable");
  }
  if (status >= 500 || status === 429) throw new GithubError("unavailable");
  if (status < 200 || status > 299) throw new GithubError("rejected", status);
  if (text.length > MAX_RESPONSE_CHARS) throw new GithubError("bad_response");
  return text;
}
