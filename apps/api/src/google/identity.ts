import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

// Comprueba los tokens de identidad de las cuentas de servicio de Google (ADR-058, P4). Es el único
// sitio que importa `jose`.

const KEYS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");
const ISSUER = "https://accounts.google.com";

export interface GoogleIdentityOptions {
  /** Para quién se emitió: el origen de la web, distinto en cada entorno. */
  readonly audience: string;
  /** La única cuenta de servicio que se acepta. */
  readonly account: string;
  /** Claves públicas de Google; los tests ponen las suyas. */
  readonly keys?: JWTVerifyGetKey | undefined;
}

/** Dice si el token es de esa cuenta y para nosotros. No lanza ni explica por qué no. */
export type VerifyIdentity = (token: string) => Promise<boolean>;

export function googleIdentity({
  audience,
  account,
  keys = createRemoteJWKSet(KEYS_URL),
}: GoogleIdentityOptions): VerifyIdentity {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer: ISSUER,
        audience,
        requiredClaims: ["exp", "iat"],
      });
      return payload["email"] === account && payload["email_verified"] === true;
    } catch {
      return false;
    }
  };
}
