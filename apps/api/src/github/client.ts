import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

import { MAX_GITHUB_OFFERS } from "../domain/limits.ts";

// GitHub App (ADR-051 y ADR-055). Único sitio que habla con GitHub. El permiso de la persona se usa
// para una sola consulta y se anula al terminar: nunca se guarda ni sale de este archivo.
// Referencia: https://docs.github.com/en/rest/apps/installations

const WEB = "https://github.com";
const API = "https://api.github.com";
const API_VERSION = "2026-03-10";
// Para toda la consulta, no por petición: la persona está esperando.
const TIMEOUT_MS = 20_000;
const REVOKE_TIMEOUT_MS = 5000;
const PAGE_SIZE = 100;
const MAX_RESPONSE_CHARS = 8 * 1024 * 1024;

/** Un repositorio que la persona puede ver y al que la app tiene acceso. */
export interface GithubRepository {
  readonly githubId: number;
  readonly installationId: number;
  /** `dueño/repo`. */
  readonly fullName: string;
  readonly private: boolean;
}

export interface GithubAccess {
  /** Si la persona ve alguna instalación de la app. */
  readonly installed: boolean;
  readonly repositories: readonly GithubRepository[];
  /** Si GitHub confirmó que anuló el permiso; si no, caduca solo. */
  readonly revoked: boolean;
}

export interface GithubClient {
  /** Página de GitHub donde la persona confirma quién es. */
  readonly authorizeUrl: (params: { state: string; codeChallenge: string }) => string;
  /** Página de GitHub donde elige a qué repositorios da acceso. */
  readonly installUrl: string;
  readonly listRepositories: (params: {
    code: string;
    codeVerifier: string;
  }) => Promise<GithubAccess>;
}

export class GithubError extends Error {
  override name = "GithubError";
  readonly code: "unavailable" | "rejected" | "bad_response";

  constructor(code: GithubError["code"]) {
    super(code);
    this.code = code;
  }
}

export interface GithubClientOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly slug: string;
  readonly redirectUri: string;
  readonly fetch?: typeof fetch | undefined;
}

// Solo lo que se usa; el resto de cada respuesta se descarta. El formato de los tokens no se
// comprueba: GitHub lo ha cambiado y pide tratarlos como texto opaco.
const Id = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const TokenResponse = Type.Object({ access_token: Type.String({ minLength: 1, maxLength: 4096 }) });
const RefusedCode = Type.Object({ error: Type.String() });
const Installations = Type.Object({
  installations: Type.Array(
    Type.Object({
      id: Id,
      suspended_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    }),
  ),
});
const Repositories = Type.Object({
  repositories: Type.Array(
    Type.Object({
      id: Id,
      full_name: Type.String({ pattern: "^[A-Za-z0-9_-]{1,100}/[A-Za-z0-9._-]{1,100}$" }),
      private: Type.Boolean(),
    }),
  ),
});

function parse<T extends TSchema>(schema: T, text: string): Static<T> {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new GithubError("bad_response");
  }
  if (!Value.Check(schema, body)) throw new GithubError("bad_response");
  return body;
}

export function githubClient({
  clientId,
  clientSecret,
  slug,
  redirectUri,
  fetch: fetchImpl = fetch,
}: GithubClientOptions): GithubClient {
  const request = async (url: URL, init: RequestInit): Promise<string> => {
    let status: number;
    let text: string;
    try {
      const response = await fetchImpl(url, {
        ...init,
        headers: { accept: "application/json", "user-agent": "infra-map", ...init.headers },
        redirect: "error",
      });
      status = response.status;
      text = await response.text();
    } catch {
      throw new GithubError("unavailable");
    }
    if (status >= 500 || status === 429) throw new GithubError("unavailable");
    if (status < 200 || status > 299) throw new GithubError("rejected");
    if (text.length > MAX_RESPONSE_CHARS) throw new GithubError("bad_response");
    return text;
  };

  const exchange = async (code: string, codeVerifier: string, signal: AbortSignal) => {
    const text = await request(new URL("/login/oauth/access_token", WEB), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      }),
      signal,
    });
    // Un código gastado o falso llega con estado 200 y un campo `error`.
    const body = parse(Type.Union([RefusedCode, TokenResponse]), text);
    if ("error" in body) throw new GithubError("rejected");
    return body.access_token;
  };

  const revoke = async (token: string): Promise<boolean> => {
    try {
      await request(new URL(`/applications/${encodeURIComponent(clientId)}/token`, API), {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          "x-github-api-version": API_VERSION,
          authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        },
        body: JSON.stringify({ access_token: token }),
        signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
      });
      return true;
    } catch {
      return false;
    }
  };

  const listWith = async (token: string, signal: AbortSignal) => {
    const get = (path: string, page: number) => {
      const url = new URL(path, API);
      url.search = new URLSearchParams({
        per_page: String(PAGE_SIZE),
        page: String(page),
      }).toString();
      return request(url, {
        headers: { authorization: `Bearer ${token}`, "x-github-api-version": API_VERSION },
        signal,
      });
    };

    const { installations } = parse(Installations, await get("/user/installations", 1));
    const active = installations.filter((item) => (item.suspended_at ?? null) === null);

    // Una página tras otra, instalación por instalación, hasta el máximo.
    const collect = async (
      found: readonly GithubRepository[],
      index: number,
      page: number,
    ): Promise<readonly GithubRepository[]> => {
      const installation = active[index];
      if (installation === undefined || found.length >= MAX_GITHUB_OFFERS) return found;
      const path = `/user/installations/${installation.id}/repositories`;
      const { repositories } = parse(Repositories, await get(path, page));
      const next = [
        ...found,
        ...repositories.map((repo) => ({
          githubId: repo.id,
          installationId: installation.id,
          fullName: repo.full_name,
          private: repo.private,
        })),
      ];
      return repositories.length < PAGE_SIZE
        ? collect(next, index + 1, 1)
        : collect(next, index, page + 1);
    };
    const found = await collect([], 0, 1);
    // Entre dos páginas la lista puede moverse y repetir un repositorio.
    const unique = new Map(found.map((repo) => [repo.githubId, repo]));
    return {
      installed: installations.length > 0,
      repositories: [...unique.values()].slice(0, MAX_GITHUB_OFFERS),
    };
  };

  return {
    authorizeUrl: ({ state, codeChallenge }) => {
      const url = new URL("/login/oauth/authorize", WEB);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url.href;
    },
    installUrl: `${WEB}/apps/${slug}/installations/new`,
    listRepositories: async ({ code, codeVerifier }) => {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const token = await exchange(code, codeVerifier, signal);
      let access: Omit<GithubAccess, "revoked">;
      try {
        access = await listWith(token, signal);
      } catch (error) {
        await revoke(token);
        throw error;
      }
      return { ...access, revoked: await revoke(token) };
    },
  };
}
