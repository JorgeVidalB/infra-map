/**
 * Límites del análisis (ADR-009, ADR-012). El repo analizado es entrada no confiable:
 * todo recorrido y toda lectura están acotados en tamaño, cantidad y tiempo.
 */
export interface Limits {
  /** Bytes máximos de un archivo que se lee. Los más grandes se saltan con una advertencia. */
  maxFileBytes: number;
  /** Archivos máximos en el índice. Al llegar, el índice se corta (análisis truncado). */
  maxFiles: number;
  /** Profundidad máxima de carpetas desde la raíz (la raíz es 0). */
  maxDepth: number;
  /** Bytes máximos leídos en total por todos los detectores. */
  maxTotalBytes: number;
  /** Tiempo máximo del análisis completo, en milisegundos. */
  timeoutMs: number;
}

export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  maxFileBytes: 1024 * 1024,
  maxFiles: 20_000,
  maxDepth: 25,
  maxTotalBytes: 64 * 1024 * 1024,
  timeoutMs: 60_000,
});

/** Combina límites parciales con los valores por defecto y rechaza valores no válidos. */
export function resolveLimits(partial: Partial<Limits> = {}): Limits {
  const limits = { ...DEFAULT_LIMITS, ...partial };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError(`límite ${key} no válido: ${value} (debe ser un entero positivo)`);
    }
  }
  return limits;
}

/**
 * Límites de la etapa de lentes (ADR-028, L4), dentro de los generales: el código se lee después
 * de los manifiestos y nunca se queda con todo el presupuesto de lectura.
 */
export interface CodeLimits {
  /** Archivos de código leídos como máximo. */
  maxFiles: number;
  /** Bytes máximos de un archivo de código; los más grandes se saltan. */
  maxFileBytes: number;
  /** Bytes de código leídos en total. */
  maxTotalBytes: number;
  /** Tiempo máximo de parseo y consultas por archivo, en milisegundos. */
  fileTimeoutMs: number;
  /** Coincidencias que se usan de un mismo archivo. */
  maxMatchesPerFile: number;
  /** Hallazgos de una lente sobre un mismo nodo. */
  maxFindingsPerNode: number;
  /** Nodos externos (`external:<host>`) que crea una lente en todo el grafo. */
  maxExternalNodes: number;
}

export const DEFAULT_CODE_LIMITS: Readonly<CodeLimits> = Object.freeze({
  maxFiles: 5000,
  maxFileBytes: 256 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
  fileTimeoutMs: 2000,
  maxMatchesPerFile: 50,
  maxFindingsPerNode: 200,
  maxExternalNodes: 50,
});
