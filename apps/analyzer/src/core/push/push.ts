/**
 * Sube un graph.json a la API (ADR-033, B11). Sin dependencias: `fetch` de Node.
 *
 * - No sigue redirecciones: el token no debe viajar a otro sitio.
 * - Un único plazo (`timeoutMs`) cubre la conexión y la lectura de la respuesta.
 * - La respuesta es no confiable: se leen 64 KiB como máximo y solo se aceptan campos con un
 *   formato estricto. Nada de su texto libre llega a la consola.
 */
import type { PushTarget } from "./target.ts";

export const MAX_RESPONSE_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ERROR_CODE = /^[a-z_]{1,40}$/;

export type PushResult =
  /** 201 (nuevo) o 200 (`duplicate`: igual que el último análisis). */
  | { kind: "uploaded"; analysisId: string; duplicate: boolean }
  /** La API rechaza la subida (4xx salvo 429). `code` solo si tiene un formato estricto. */
  | { kind: "rejected"; status: number; code?: string | undefined; issues?: number | undefined }
  /** Fallo reintentable: red, plazo agotado, 429 o 5xx. */
  | { kind: "unavailable"; reason: "network" | "timeout" | "rate_limited" | "server" }
  /** Respuesta que no cumple el protocolo (redirección, 2xx sin la forma esperada…). */
  | { kind: "unexpected"; reason: "redirect" | "response"; status: number };

export interface PushOptions {
  userAgent: string;
  /** Para tests; por defecto, `fetch` global. */
  fetch?: typeof fetch | undefined;
}

export async function pushGraph(
  text: string,
  target: PushTarget,
  { userAgent, fetch: fetchImpl = fetch }: PushOptions,
): Promise<PushResult> {
  const signal = AbortSignal.timeout(target.timeoutMs);
  let status: number;
  let body: unknown;
  try {
    const response = await fetchImpl(target.url, {
      method: "POST",
      redirect: "manual",
      signal,
      headers: {
        authorization: `Bearer ${target.token}`,
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": userAgent,
      },
      body: text,
    });
    status = response.status;
    if (status >= 300 && status < 400) {
      await response.body?.cancel();
      return { kind: "unexpected", reason: "redirect", status };
    }
    body = await readJson(response);
  } catch (error) {
    // El mensaje del error no se propaga: podría citar la URL o detalles del servidor.
    return { kind: "unavailable", reason: isTimeout(error) ? "timeout" : "network" };
  }
  return interpret(status, body);
}

function interpret(status: number, body: unknown): PushResult {
  if (status === 200 || status === 201) {
    const analysisId = analysisIdOf(body);
    if (analysisId === undefined) return { kind: "unexpected", reason: "response", status };
    return { kind: "uploaded", analysisId, duplicate: status === 200 };
  }
  if (status === 429) return { kind: "unavailable", reason: "rate_limited" };
  if (status >= 500) return { kind: "unavailable", reason: "server" };
  if (status >= 400) {
    const code = field(body, "error");
    const issues = field(body, "issues");
    return {
      kind: "rejected",
      status,
      ...(typeof code === "string" && ERROR_CODE.test(code) ? { code } : {}),
      ...(Array.isArray(issues) ? { issues: issues.length } : {}),
    };
  }
  return { kind: "unexpected", reason: "response", status };
}

function analysisIdOf(body: unknown): string | undefined {
  const analysis = field(body, "analysis");
  const id = field(analysis, "id");
  return typeof id === "string" && UUID.test(id) ? id : undefined;
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

/** Lee el cuerpo hasta `MAX_RESPONSE_BYTES`; si es mayor o no es JSON, devuelve `undefined`. */
async function readJson(response: Response): Promise<unknown> {
  if (response.body === null) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Salir del bucle cancela el stream: no se descarga el resto.
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_RESPONSE_BYTES) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

function isTimeout(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}
