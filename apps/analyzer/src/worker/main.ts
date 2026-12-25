/**
 * Entrada del proceso de análisis. El trabajo llega por la entrada estándar, no por los argumentos:
 * así su clave no sale en la lista de procesos (ADR-056, J9). No escribe nada que venga del repo.
 */
import { text } from "node:stream/consumers";
import { runJob, type WorkerJob } from "./run.ts";

/** Incluye la descarga. Pasado un margen, quien lo lanzó mata el proceso. */
const TIMEOUT_MS = 10 * 60_000;

function parseJob(input: string): WorkerJob {
  const { api, jobId, secret, dir } = JSON.parse(input) as Record<string, unknown>;
  const fields = [api, jobId, secret, dir];
  if (!fields.every((field) => typeof field === "string")) throw new TypeError("entrada no válida");
  return { api, jobId, secret, dir } as WorkerJob;
}

try {
  await runJob(parseJob(await text(process.stdin)), { signal: AbortSignal.timeout(TIMEOUT_MS) });
} catch (error) {
  // Solo el tipo: el mensaje podría citar una ruta o la entrada.
  console.error(`infra-map worker: ${error instanceof Error ? error.name : "error"}`);
  process.exitCode = 1;
}
