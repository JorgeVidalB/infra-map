import { Type } from "typebox";
import { Value } from "typebox/value";

import { type LoginProvider, LoginError, type ProviderUser } from "./provider.ts";

// WorkOS AuthKit (ADR-049 y ADR-053, L1): código de autorización con PKCE y clave secreta. Se llama
// a su API directamente. Referencia: https://workos.com/docs/reference/authkit/authentication

const API = "https://api.workos.com";
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 64 * 1024;
const NAME_MAX = 200;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

export interface WorkosOptions {
  readonly clientId: string;
  readonly apiKey: string;
  /** Vuelta del login: la ruta `/callback` de la API vista desde la web. */
  readonly redirectUri: string;
  /** A dónde vuelve el navegador después de salir. */
  readonly logoutReturnTo: string;
  readonly fetch?: typeof fetch | undefined;
}

// Solo lo que se usa; el resto de la respuesta (los tokens de WorkOS) se descarta.
const AuthenticateResponse = Type.Object({
  user: Type.Object({
    id: Type.String({ pattern: ID.source }),
    email: Type.String({ maxLength: 254, pattern: "^[^\\s@]+@[^\\s@]+$" }),
    email_verified: Type.Boolean(),
    first_name: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    last_name: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  }),
  access_token: Type.String(),
});

function displayName(parts: readonly (string | null | undefined)[]): string | undefined {
  const name = parts
    .filter((part) => typeof part === "string")
    .join(" ")
    .replaceAll(/[\p{Cc}\s]+/gu, " ")
    .trim();
  // Por caracteres, no por unidades UTF-16: no parte un emoji.
  return name === "" ? undefined : Array.from(name).slice(0, NAME_MAX).join("").trim();
}

// `sid` del token de acceso. No se comprueba la firma: el token llega por TLS directamente de
// WorkOS y el valor solo sirve para la dirección de salida.
function sessionIdOf(accessToken: string): string | undefined {
  try {
    const payload = Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8");
    const { sid } = JSON.parse(payload) as { sid?: unknown };
    return typeof sid === "string" && ID.test(sid) ? sid : undefined;
  } catch {
    return undefined;
  }
}

function parseUser(text: string): ProviderUser {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new LoginError("bad_response");
  }
  if (!Value.Check(AuthenticateResponse, body)) throw new LoginError("bad_response");
  const { user, access_token: accessToken } = body;
  // Las invitaciones van ligadas al correo: sin verificar no vale (ADR-053, L6).
  if (!user.email_verified) throw new LoginError("email_unverified");
  return {
    subject: user.id,
    email: user.email.toLowerCase(),
    name: displayName([user.first_name, user.last_name]),
    providerSessionId: sessionIdOf(accessToken),
  };
}

export function workosProvider({
  clientId,
  apiKey,
  redirectUri,
  logoutReturnTo,
  fetch: fetchImpl = fetch,
}: WorkosOptions): LoginProvider {
  return {
    id: "workos",
    authorizationUrl: ({ state, codeChallenge }) => {
      const url = new URL("/user_management/authorize", API);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        provider: "authkit",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url.href;
    },
    exchange: async ({ code, codeVerifier }) => {
      let status: number;
      let text: string;
      try {
        const response = await fetchImpl(new URL("/user_management/authenticate", API), {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: apiKey,
            grant_type: "authorization_code",
            code,
            code_verifier: codeVerifier,
          }),
          redirect: "error",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        status = response.status;
        text = await response.text();
      } catch {
        throw new LoginError("provider_unavailable");
      }
      if (status >= 500 || status === 429) throw new LoginError("provider_unavailable");
      if (status !== 200) throw new LoginError("rejected");
      if (text.length > MAX_RESPONSE_CHARS) throw new LoginError("bad_response");
      return parseUser(text);
    },
    logoutUrl: (providerSessionId) => {
      const url = new URL("/user_management/sessions/logout", API);
      url.search = new URLSearchParams({
        session_id: providerSessionId,
        return_to: logoutReturnTo,
      }).toString();
      return url.href;
    },
  };
}
