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
