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

export class Diagnostics {
  readonly #warnings: AnalysisWarning[] = [];
  #omitted = 0;

  warn(code: WarningCode, message: string, path?: string): void {
    if (this.#warnings.length >= MAX_WARNINGS) {
      this.#omitted++;
      return;
    }
    this.#warnings.push(path === undefined ? { code, message } : { code, message, path });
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
