/** La clave de un trabajo a cambio de la identidad del contenedor (ADR-058, P4). */

const IDENTITY_URL =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";
const METADATA_TIMEOUT_MS = 10_000;
/** La API y su base pueden estar arrancando. */
const API_TIMEOUT_MS = 60_000;

export interface JobKeyRequest {
  /** Origen de la API, sin barra final. */
  api: string;
  jobId: string;
  /** Para quién es el token: el origen de la web de este entorno. */
  audience: string;
}

/** `undefined` si la API dice que ese trabajo no está esperando a nadie. */
export async function requestJobKey(
  { api, jobId, audience }: JobKeyRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<string | undefined> {
  const url = `${IDENTITY_URL}?audience=${encodeURIComponent(audience)}&format=full`;
  const identity = await fetchImpl(url, {
    headers: { "metadata-flavor": "Google" },
    redirect: "error",
    signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
  });
  if (!identity.ok) throw new Error("sin identidad");
  const response = await fetchImpl(`${api}/v1/jobs/${encodeURIComponent(jobId)}/key`, {
    method: "POST",
    headers: { authorization: `Bearer ${(await identity.text()).trim()}` },
    redirect: "error",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("la API no dio la clave");
  const { secret } = (await response.json()) as { secret?: unknown };
  if (typeof secret !== "string") throw new Error("respuesta no válida");
  return secret;
}
