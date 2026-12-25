import { Type } from "typebox";
import { Value } from "typebox/value";

// La identidad de la propia API en Google Cloud (ADR-058). La da el servidor de metadatos, que solo
// existe dentro de Cloud Run: no hay claves que guardar.

const TOKEN_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const TIMEOUT_MS = 10_000;
/** Se pide otro antes de que caduque, para que no lo haga a mitad de una petición. */
const MARGIN_SECONDS = 60;

const TokenResponse = Type.Object({
  access_token: Type.String({ minLength: 1 }),
  expires_in: Type.Number(),
});

export class GoogleError extends Error {
  override name = "GoogleError";
  /** Estado HTTP; sin él, Google no respondió o respondió algo inesperado. */
  readonly status: number | undefined;

  constructor(status?: number) {
    super(status === undefined ? "Google no responde" : `Google respondió ${status}`);
    this.status = status;
  }
}

/** Como `fetch`, pero un fallo de red o un estado de error es un `GoogleError` sin detalles. */
export async function googleRequest(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<unknown> {
  let status: number;
  let body: unknown;
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    ({ status } = response);
    const text = await response.text();
    body = response.ok && text !== "" ? JSON.parse(text) : undefined;
  } catch {
    throw new GoogleError();
  }
  if (status < 200 || status > 299) throw new GoogleError(status);
  return body;
}

export type AccessToken = () => Promise<string>;

export function metadataAccessToken(fetchImpl: typeof fetch = fetch): AccessToken {
  let cached: { token: string; until: number } | undefined;
  return async () => {
    if (cached !== undefined && Date.now() < cached.until) return cached.token;
    const body = await googleRequest(fetchImpl, TOKEN_URL, {
      headers: { "metadata-flavor": "Google" },
    });
    if (!Value.Check(TokenResponse, body)) throw new GoogleError();
    cached = {
      token: body.access_token,
      until: Date.now() + (body.expires_in - MARGIN_SECONDS) * 1000,
    };
    return cached.token;
  };
}
