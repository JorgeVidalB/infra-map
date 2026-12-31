/**
 * Un análisis en segundo plano (ADR-050 y ADR-056): pide su trabajo a la API, descarga el código, lo
 * analiza y sube el mapa. Si el trabajo es un arreglo (ADR-061), calcula sus cambios. No conoce la base de datos ni la clave de la app de GitHub.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { SCHEMA_VERSION } from "@infra-map/graph-schema";
import { analyze, GENERATOR } from "../core/analyze.ts";
import { downloadRepository, revokeToken, type Archive } from "./download.ts";
import { fixFiles, readFixWork } from "./fix.ts";
import { WorkerError, type WorkerFailure } from "./errors.ts";

export interface WorkerJob {
  /** Origen de la API, sin barra final. */
  api: string;
  jobId: string;
  /** Clave de un solo uso de este trabajo. */
  secret: string;
  /** Carpeta temporal vacía. La borra quien lanza el proceso. */
  dir: string;
}

export interface RunOptions {
  signal: AbortSignal;
  fetch?: typeof fetch;
}

/** Más que en la CLI: aquí no espera nadie delante. El plazo total lo pone `signal`. */
const ANALYZE_TIMEOUT_MS = 5 * 60_000;
const API_TIMEOUT_MS = 60_000;

const FULL_NAME = /^[A-Za-z0-9_-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;

function readArchive(data: unknown): Archive | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const { token, fullName, commit } = data as Record<string, unknown>;
  if (typeof token !== "string" || typeof fullName !== "string" || typeof commit !== "string") {
    return undefined;
  }
  // Van en una dirección: se comprueban aunque vengan de nuestra API.
  if (!FULL_NAME.test(fullName) || !/^[0-9a-f]{40,64}$/.test(commit)) return undefined;
  return { token, fullName, commit };
}

/** Devuelve si subió un mapa o un arreglo. No lanza: los fallos se cuentan a la API. */
export async function runJob(
  { api, jobId, secret, dir }: WorkerJob,
  { signal, fetch: fetchImpl = fetch }: RunOptions,
): Promise<boolean> {
  const post = (action: string, body: string) =>
    fetchImpl(`${api}/v1/jobs/${jobId}/${action}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });

  const claimed = await post(
    "claim",
    JSON.stringify({ schemaVersion: SCHEMA_VERSION, analyzerVersion: GENERATOR.version }),
  );
  // La API ya ha decidido no seguir: ni el código ni las reglas han cambiado, o GitHub no deja leerlo.
  if (claimed.status === 204) return false;
  if (claimed.status !== 200) return false;

  let code: WorkerFailure;
  try {
    const work: unknown = await claimed.json();
    const fix = readFixWork(work);
    if (fix !== undefined) {
      const sent = await post("fix", JSON.stringify({ files: await fixFiles(fix, signal) }));
      await sent.body?.cancel();
      if (sent.ok) return true;
      if (sent.status === 404) return false;
      throw new WorkerError("internal");
    }
    const archive = readArchive(work);
    if (archive === undefined) throw new WorkerError("internal");
    const root = path.join(dir, "repo");
    await mkdir(root);
    try {
      await downloadRepository(archive, root, { signal, fetch: fetchImpl });
    } finally {
      await revokeToken(archive.token, fetchImpl);
    }
    const { graph } = await analyze(root, {
      name: path.basename(archive.fullName),
      limits: { timeoutMs: ANALYZE_TIMEOUT_MS },
      signal,
    });
    const saved = await post("result", JSON.stringify(graph));
    await saved.body?.cancel();
    if (saved.ok) return true;
    // 404: borraron el proyecto o desconectaron el repositorio. No queda a quién avisar.
    if (saved.status === 404) return false;
    code = saved.status === 413 ? "too_large" : "internal";
  } catch (error) {
    if (signal.aborted) code = "timeout";
    else code = error instanceof WorkerError ? error.code : "internal";
  }
  const told = await post("failure", JSON.stringify({ code }));
  await told.body?.cancel();
  return false;
}
