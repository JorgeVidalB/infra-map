/** Por qué no se pudo analizar. Son los códigos que admite la API: nunca viaja un texto libre. */
export type WorkerFailure = "github" | "too_large" | "timeout" | "internal";

export class WorkerError extends Error {
  override name = "WorkerError";
  readonly code: WorkerFailure;

  constructor(code: WorkerFailure) {
    super(code);
    this.code = code;
  }
}
