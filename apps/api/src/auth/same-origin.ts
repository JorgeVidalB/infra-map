import type { FastifyRequest } from "fastify";

import { HttpError } from "../http-error.ts";

// CSRF (ADR-053, L3): un cambio hecho con la cookie exige el `Origin` exacto de la web. Los
// navegadores lo mandan siempre en estas peticiones y una página no puede falsificarlo; sin él, 403.
export function requireSameOrigin(request: FastifyRequest, webOrigin: string): void {
  if (request.headers.origin !== webOrigin) throw new HttpError(403);
}
