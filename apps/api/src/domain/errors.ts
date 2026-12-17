// Errores del dominio (ADR-033, B8). No dependen de Fastify: la capa HTTP los traduce a un estado y
// un código estable. Nunca llevan datos de la petición.

export const DOMAIN_ERRORS = {
  not_found: 404,
  already_exists: 409,
  quota_exceeded: 409,
} as const;

export type DomainErrorCode = keyof typeof DOMAIN_ERRORS;

export class DomainError extends Error {
  override name = "DomainError";
  readonly code: DomainErrorCode;
  readonly statusCode: number;

  constructor(code: DomainErrorCode) {
    super(code);
    this.code = code;
    this.statusCode = DOMAIN_ERRORS[code];
  }
}
