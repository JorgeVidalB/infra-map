import { describe, expect, it, vi } from "vitest";

import { LoginError } from "./provider.ts";
import { workosProvider } from "./workos.ts";

const USER = {
  id: "user_01",
  email: "Ana@Example.com",
  email_verified: true,
  first_name: "Ana",
  last_name: "Ruiz",
};
const ATTEMPT = { code: "codigo", codeVerifier: "verificador" };

function accessToken(payload: unknown): string {
  return `e30.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.firma`;
}

function provider(reply: () => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(reply);
  const workos = workosProvider({
    clientId: "client_prueba",
    apiKey: "sk_prueba",
    redirectUri: "http://localhost:5173/api/v1/auth/callback",
    logoutReturnTo: "http://localhost:5173",
    fetch: fetchMock,
  });
  return { workos, fetchMock };
}

function replies(body: unknown, status = 200) {
  return provider(async () => new Response(JSON.stringify(body), { status }));
}

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof LoginError ? error.failure : "otro error";
  }
  return "sin error";
}

describe("workosProvider", () => {
  it("pide el código con state y PKCE, sin la clave", () => {
    const { workos } = replies({});
    const url = new URL(workos.authorizationUrl({ state: "s", codeChallenge: "c" }));
    expect(url.origin + url.pathname).toBe("https://api.workos.com/user_management/authorize");
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: "client_prueba",
      redirect_uri: "http://localhost:5173/api/v1/auth/callback",
      response_type: "code",
      provider: "authkit",
      state: "s",
      code_challenge: "c",
      code_challenge_method: "S256",
    });
  });

  it("cambia el código con PKCE y la clave a la vez, sin seguir redirecciones", async () => {
    const { workos, fetchMock } = replies({
      user: USER,
      access_token: accessToken({ sid: "session_01" }),
    });
    expect(await workos.exchange(ATTEMPT)).toStrictEqual({
      subject: "user_01",
      email: "ana@example.com",
      name: "Ana Ruiz",
      providerSessionId: "session_01",
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.workos.com/user_management/authenticate");
    expect(init?.redirect).toBe("error");
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      client_id: "client_prueba",
      client_secret: "sk_prueba",
      grant_type: "authorization_code",
      code: "codigo",
      code_verifier: "verificador",
    });
  });

  it("acepta una cuenta sin nombre y un token de acceso ilegible", async () => {
    const { workos } = replies({
      user: { ...USER, first_name: null, last_name: undefined },
      access_token: "no-es-un-jwt",
    });
    const user = await workos.exchange(ATTEMPT);
    expect([user.name, user.providerSessionId]).toStrictEqual([undefined, undefined]);
  });

  it("limpia los caracteres de control del nombre y lo acorta", async () => {
    const { workos } = replies({
      user: { ...USER, first_name: "A\u0000\n na", last_name: "x".repeat(500) },
      access_token: "",
    });
    const { name } = await workos.exchange(ATTEMPT);
    expect(name).toBe(`A na ${"x".repeat(195)}`);
  });

  it.each([
    ["código rechazado", { error: "invalid_grant" }, 400, "rejected"],
    ["demasiadas peticiones", {}, 429, "provider_unavailable"],
    ["fallo del proveedor", {}, 503, "provider_unavailable"],
    ["respuesta sin usuario", { access_token: "" }, 200, "bad_response"],
    ["id con otra forma", { user: { ...USER, id: "a b" }, access_token: "" }, 200, "bad_response"],
    [
      "correo sin verificar",
      { user: { ...USER, email_verified: false }, access_token: "" },
      200,
      "email_unverified",
    ],
  ])("%s", async (_label, body, status, expected) => {
    expect(await failure(replies(body, status).workos.exchange(ATTEMPT))).toBe(expected);
  });

  it("sin red o con una respuesta que no es JSON", async () => {
    const offline = provider(() => Promise.reject(new TypeError("fetch failed")));
    expect(await failure(offline.workos.exchange(ATTEMPT))).toBe("provider_unavailable");
    const html = provider(async () => new Response("<html>"));
    expect(await failure(html.workos.exchange(ATTEMPT))).toBe("bad_response");
  });

  it("la salida cierra la sesión de WorkOS y vuelve a la web", () => {
    const url = new URL(replies({}).workos.logoutUrl("session_01"));
    expect(url.pathname).toBe("/user_management/sessions/logout");
    expect(url.searchParams.get("session_id")).toBe("session_01");
    expect(url.searchParams.get("return_to")).toBe("http://localhost:5173");
  });
});
