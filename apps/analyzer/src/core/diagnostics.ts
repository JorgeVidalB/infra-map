/**
 * Advertencias del análisis: problemas que no impiden producir un grafo (archivo saltado,
 * symlink ignorado, detector que falló). Nunca incluyen contenido de archivos del repo.
 */
export type WarningCode =
  | "symlink-skipped"
  | "special-file-skipped"
  | "file-too-large"
  | "read-budget-exceeded"
  | "read-failed"
  | "dir-unreadable"
  | "max-depth"
  | "max-files"
  | "timeout"
  | "detector-failed"
  | "detector-warning"
  | "invalid-node"
  | "invalid-edge"
  | "invalid-finding"
  | "lens-failed"
  | "code-skipped"
  | "code-limit"
  | "warnings-omitted";

export interface AnalysisWarning {
  code: WarningCode;
  message: string;
  /** Ruta relativa a la raíz del repo, si aplica. */
  path?: string;
}

/** Máximo de advertencias guardadas; el resto solo se cuenta, para no inundar la salida. */
export const MAX_WARNINGS = 200;

/**
 * Archivos que no se leyeron o no se analizaron, para la cobertura (ADR-038). Se guardan aparte de
 * las advertencias, sin su tope: la cobertura los cuenta todos. `limit` = por un límite del
 * análisis; `skipped` = no se pudo leer o analizar.
 */
export type SkipKind = "limit" | "skipped";

const SKIP_KINDS: Partial<Record<WarningCode, SkipKind>> = {
  "file-too-large": "skipped",
  "read-failed": "skipped",
  "code-skipped": "skipped",
  "read-budget-exceeded": "limit",
  "code-limit": "limit",
};

/** Máximo de archivos saltados que se recuerdan (el mismo que el de archivos del índice). */
export const MAX_SKIPPED = 20_000;

export class Diagnostics {
  readonly #warnings: AnalysisWarning[] = [];
  readonly #skipped = new Map<string, SkipKind>();
  #omitted = 0;

  warn(code: WarningCode, message: string, path?: string): void {
    const kind = SKIP_KINDS[code];
    if (kind !== undefined && path !== undefined && this.#skipped.size < MAX_SKIPPED) {
      // El primer motivo de cada archivo es el que cuenta.
      if (!this.#skipped.has(path)) this.#skipped.set(path, kind);
    }
    if (this.#warnings.length >= MAX_WARNINGS) {
      this.#omitted++;
      return;
    }
    this.#warnings.push(path === undefined ? { code, message } : { code, message, path });
  }

  /** Archivos saltados (ruta → motivo), para la cobertura. */
  skipped(): ReadonlyMap<string, SkipKind> {
    return this.#skipped;
  }

  /** Advertencias guardadas y, si hubo más, una final con cuántas se omitieron. */
  list(): AnalysisWarning[] {
    if (this.#omitted === 0) return [...this.#warnings];
    return [
      ...this.#warnings,
      { code: "warnings-omitted", message: `${this.#omitted} advertencias más omitidas` },
    ];
  }
}
