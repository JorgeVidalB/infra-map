/**
 * Entrada del análisis en Cloud Run (ADR-058, P3 y P4). Solo recibe el id de su trabajo; demuestra a la
 * API quién es con la identidad que Google da al contenedor y ella le entrega su clave.
 */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { requestJobKey } from "./identity.ts";
import { runJob } from "./run.ts";

/** Incluye la descarga. Cloud Run mata el contenedor un poco después. */
const TIMEOUT_MS = 10 * 60_000;

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new TypeError(`falta ${name}`);
  return value;
}

try {
  const api = required("API_URL");
  const jobId = required("JOB_ID");
  const secret = await requestJobKey({ api, jobId, audience: required("API_AUDIENCE") });
  // Sin clave: el trabajo ya no existe o lo tiene otro contenedor.
  if (secret !== undefined) {
    const dir = await mkdtemp(path.join(tmpdir(), "infra-map-job-"));
    // No hace falta borrarla: el contenedor se destruye con ella.
    await runJob({ api, jobId, secret, dir }, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  }
} catch (error) {
  // Solo el tipo: el mensaje podría citar una ruta o la entrada.
  console.error(`infra-map worker: ${error instanceof Error ? error.name : "error"}`);
  process.exitCode = 1;
}
