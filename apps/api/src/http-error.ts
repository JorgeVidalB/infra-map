// Error HTTP sin mensaje propio: el manejador de errores responde solo `{ "error": "<código>" }`
// derivado del estado (ADR-032, A5).
export class HttpError extends Error {
  override name = "HttpError";

  readonly statusCode: number;

  constructor(statusCode: number) {
    super(String(statusCode));
    this.statusCode = statusCode;
  }
}
