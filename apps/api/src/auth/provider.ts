import type { IdentityProvider } from "../db/schema.ts";

// Proveedor de login (ADR-049). Las rutas solo conocen esta interfaz: los tests usan uno simulado
// y cambiar de proveedor no toca sesiones ni permisos.

export interface ProviderUser {
  /** Id de la cuenta en el proveedor. */
  readonly subject: string;
  /** Correo verificado, en minúsculas. */
  readonly email: string;
  readonly name: string | undefined;
  /** Sesión en el proveedor, para cerrarla al salir. */
  readonly providerSessionId: string | undefined;
}

export interface LoginProvider {
  readonly id: IdentityProvider;
  authorizationUrl: (request: { state: string; codeChallenge: string }) => string;
  /** Cambia el código por la persona. Lanza `LoginError`. */
  exchange: (request: { code: string; codeVerifier: string }) => Promise<ProviderUser>;
  /** Página del proveedor que cierra su sesión y vuelve a la web. */
  logoutUrl: (providerSessionId: string) => string;
}

/** Lo que falló, como código fijo: nunca cita la respuesta del proveedor. */
export type LoginFailure =
  | "provider_unavailable"
  | "rejected"
  | "bad_response"
  | "email_unverified";

export class LoginError extends Error {
  override name = "LoginError";
  readonly failure: LoginFailure;

  constructor(failure: LoginFailure) {
    super(failure);
    this.failure = failure;
  }
}
