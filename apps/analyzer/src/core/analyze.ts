/**
 * `analyze(ruta) → Graph` (ADR-003, ADR-012): índice seguro del repo → detectores → ensamblador.
 * Librería pura: no escribe en consola; las advertencias se devuelven.
 */
import path from "node:path";
import type { Graph } from "@infra-map/graph-schema";
import pkg from "../../package.json" with { type: "json" };
import { assemble, clamp, type DetectorOutput } from "./assemble/assemble.ts";
import { DEFAULT_DETECTORS } from "./detect/index.ts";
import type { Detector } from "./detect/types.ts";
import { Diagnostics, type AnalysisWarning } from "./diagnostics.ts";
import { makeId } from "./ids.ts";
import { resolveLimits, type Limits } from "./limits.ts";
import { compare, RepoReader } from "./repo/reader.ts";

export interface AnalyzeOptions {
  /** Nombre del proyecto y del repo en `analysis.sources`. Por defecto, el de la carpeta. */
  name?: string;
  limits?: Partial<Limits>;
  /** Detectores a usar. Por defecto, `DEFAULT_DETECTORS`. */
  detectors?: readonly Detector[];
  /** Cancelación externa (ej. el worker de la fase 7). */
  signal?: AbortSignal;
  /** Reloj inyectable para `generatedAt` (tests deterministas). */
  now?: () => Date;
}

export interface AnalyzeResult {
  graph: Graph;
  warnings: AnalysisWarning[];
  /** `true` si se cortó por un límite o por tiempo: el grafo es parcial. */
  truncated: boolean;
}

export const GENERATOR = { name: "infra-map", version: pkg.version } as const;

/**
 * Analiza la carpeta `rootPath`. Lanza `RepoAccessError` si no se puede abrir y propaga la
 * cancelación externa; los demás problemas (archivos saltados, detectores que fallan, tiempo
 * agotado) quedan como advertencias y el resultado se marca como truncado si es parcial.
 */
export async function analyze(
  rootPath: string,
  options: AnalyzeOptions = {},
): Promise<AnalyzeResult> {
  const limits = resolveLimits(options.limits);
  const generatedAt = (options.now ?? (() => new Date()))();
  const diagnostics = new Diagnostics();
  const timeout = AbortSignal.timeout(limits.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  const repo = await RepoReader.open(rootPath, { limits, signal, diagnostics });
  const name = clamp(options.name ?? path.basename(repo.root), 200) || "repo";

  // En serie y en orden fijo: el presupuesto de lectura se reparte siempre igual (determinismo).
  const detectors = (options.detectors ?? DEFAULT_DETECTORS).toSorted((a, b) =>
    compare(a.id, b.id),
  );
  const outputs: DetectorOutput[] = [];
  for (const detector of detectors) {
    if (signal.aborted) break;
    try {
      // oxlint-disable-next-line no-await-in-loop -- en serie a propósito (determinismo)
      const result = await untilAborted(detector.detect({ repo, source: name, signal }), signal);
      outputs.push({ detector: detector.id, priority: detector.priority, result });
    } catch (error) {
      if (signal.aborted) break;
      // Solo el tipo de error: su mensaje puede citar contenido del repo (ej. JSON.parse).
      diagnostics.warn("detector-failed", `${detector.id} falló (${errorName(error)})`);
    }
  }

  if (signal.aborted && !timeout.aborted) throw options.signal?.reason;
  if (timeout.aborted) {
    diagnostics.warn("timeout", `se superó el tiempo máximo (${limits.timeoutMs} ms)`);
  }

  const graph = assemble({
    project: { id: makeId(name), name },
    source: { name },
    generatedAt,
    generator: { ...GENERATOR },
    outputs,
    diagnostics,
  });
  return { graph, warnings: diagnostics.list(), truncated: repo.truncated || timeout.aborted };
}

/** Espera la promesa, pero deja de esperar si se aborta (un detector colgado no bloquea). */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function errorName(error: unknown): string {
  if (error instanceof Error) {
    const code = "code" in error && typeof error.code === "string" ? ` ${error.code}` : "";
    return `${error.name}${code}`;
  }
  return typeof error;
}
