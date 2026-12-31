/**
 * `analyze(ruta) → Graph` (ADR-003, ADR-012, ADR-028): índice seguro del repo → detectores →
 * ensamblado previo → lentes → ensamblador. Librería pura: no escribe en consola; las
 * advertencias se devuelven. Al final, la cobertura (ADR-038) dice qué no se entendió.
 */
import path from "node:path";
import type { Coverage, Graph } from "@infra-map/graph-schema";
import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import pkg from "../../package.json" with { type: "json" };
import { assemble, clamp, type DetectorOutput } from "./assemble/assemble.ts";
import { CodeParser } from "./code/parser.ts";
import { computeCoverage } from "./report/coverage.ts";
import { DEFAULT_DETECTORS } from "./detect/index.ts";
import type { Detector, NodeDependencies } from "./detect/types.ts";
import { Diagnostics, type AnalysisWarning } from "./diagnostics.ts";
import { makeId } from "./ids.ts";
import { DEFAULT_LENSES } from "./lens/index.ts";
import type { Lens } from "./lens/types.ts";
import { resolveLimits, type Limits } from "./limits.ts";
import { compare, RepoReader } from "./repo/reader.ts";

export interface AnalyzeOptions {
  /** Nombre del proyecto y del repo en `analysis.sources`. Por defecto, el de la carpeta. */
  name?: string;
  limits?: Partial<Limits>;
  /** Detectores a usar. Por defecto, `DEFAULT_DETECTORS`. */
  detectors?: readonly Detector[];
  /** Lentes a usar después de los detectores. Por defecto, `DEFAULT_LENSES`. */
  lenses?: readonly Lens[];
  /** Cancelación externa (ej. el worker de la fase 7). */
  signal?: AbortSignal;
  /** Reloj inyectable para `generatedAt` (tests deterministas). */
  now?: () => Date;
}

export interface AnalyzeResult {
  /** El grafo, siempre con su cobertura (ADR-038). */
  graph: Graph & { coverage: Coverage };
  warnings: AnalysisWarning[];
  /** `true` si se cortó por un límite o por tiempo: el grafo es parcial. */
  truncated: boolean;
}

/** Huella del código, que pone el empaquetado. Sin empaquetar (tests y mapa de ejemplo) no existe. */
declare const ANALYZER_FINGERPRINT: string | undefined;

const build = typeof ANALYZER_FINGERPRINT === "string" ? `+${ANALYZER_FINGERPRINT}` : "";

/** Firma de cada mapa: permite avisar si dos se hicieron con reglas distintas (ADR-066, H6). */
export const GENERATOR = { name: "infra-map", version: `${pkg.version}${build}` } as const;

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

  const base = {
    project: { id: makeId(name), name },
    source: { name },
    generatedAt,
    generator: { ...GENERATOR },
  };
  const lenses = (options.lenses ?? DEFAULT_LENSES).toSorted((a, b) => compare(a.id, b.id));
  let lensTruncated = false;
  const doneLenses = new Set<string>();
  if (lenses.length > 0 && !signal.aborted) {
    // Ensamblado previo: las lentes ven los nodos finales de los detectores. Sus avisos se
    // descartan aquí; el ensamblado final los vuelve a dar.
    const { nodes } = assemble({ ...base, outputs, diagnostics: new Diagnostics() });
    const hostAliases = new Map<string, string>();
    const nodeIds = new Set(nodes.map((n) => n.id));
    const dependencies: NodeDependencies[] = [];
    for (const { result } of outputs) {
      for (const alias of result.hostAliases ?? []) hostAliases.set(alias.host, alias.nodeId);
      for (const deps of result.dependencies ?? []) {
        if (nodeIds.has(deps.nodeId)) dependencies.push(deps);
      }
    }
    const code = await CodeParser.create();
    try {
      for (const lens of lenses) {
        if (signal.aborted) break;
        try {
          const context = {
            repo,
            source: name,
            signal,
            nodes,
            hostAliases,
            dependencies,
            code,
            diagnostics,
          };
          // Sin `untilAborted`: la lente mira la señal en cada archivo, y el parser no se puede
          // liberar mientras ella lo usa.
          // oxlint-disable-next-line no-await-in-loop -- en serie a propósito (determinismo)
          const result = await lens.analyze(context);
          lensTruncated ||= result.truncated === true;
          doneLenses.add(lens.id);
          outputs.push({ detector: `lens:${lens.id}`, priority: lens.priority, result });
        } catch (error) {
          if (signal.aborted) break;
          diagnostics.warn("lens-failed", `${lens.id} falló (${errorName(error)})`);
        }
      }
    } finally {
      code.delete();
    }
  }

  if (signal.aborted && !timeout.aborted) throw options.signal?.reason;
  if (timeout.aborted) {
    diagnostics.warn("timeout", `se superó el tiempo máximo (${limits.timeoutMs} ms)`);
  }

  const assembled = assemble({ ...base, outputs, diagnostics });
  const truncated = repo.truncated || timeout.aborted || lensTruncated;
  const coverage = computeCoverage({
    files: repo.files(),
    nodes: assembled.nodes,
    source: name,
    skipped: diagnostics.skipped(),
    complete: !truncated,
  });
  // Solo las de las lentes que terminaron: el prefijo de una regla es su lente (ADR-070).
  const rules = ALERT_RULE_IDS.filter((rule) => doneLenses.has(rule.split("/")[0]!)).map(ruleMark);
  const analysis = { ...assembled.analysis, rules };
  return { graph: { ...assembled, analysis, coverage }, warnings: diagnostics.list(), truncated };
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
