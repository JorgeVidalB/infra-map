import { type KeyObject, sign } from "node:crypto";

import { type Static, Type } from "typebox";

import { API, API_VERSION, githubRequest, GithubError, Id, parse } from "./http.ts";

// Permisos de la app para un repositorio conectado (ADR-051, G3 y G4). La clave privada de la app solo
// se usa aquí, para pedir un permiso limitado a un repositorio, que caduca en una hora. Lo usan las dos
// apps: la que lee y la que propone cambios (ADR-060).
// Referencia: https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app

const TIMEOUT_MS = 20_000;
// GitHub admite 10 minutos como mucho, y pide restar un minuto por si los relojes no van iguales.
const JWT_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 60;

export interface InstalledRepository {
  readonly installationId: number;
  readonly githubId: number;
}

export interface AppKey {
  readonly clientId: string;
  readonly privateKey: KeyObject;
  readonly fetch?: typeof fetch | undefined;
}

const Granted = Type.Object({
  token: Type.String({ minLength: 1, maxLength: 4096 }),
  repositories: Type.Array(
    Type.Object({
      id: Id,
      full_name: Type.String({ pattern: "^[A-Za-z0-9_-]{1,100}/[A-Za-z0-9._-]{1,100}$" }),
      default_branch: Type.String({ minLength: 1, maxLength: 255 }),
    }),
    { minItems: 1, maxItems: 1 },
  ),
});
export type GrantedRepository = Static<typeof Granted>["repositories"][number];

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function appToken({ clientId, privateKey }: AppKey): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: clientId, iat: now - CLOCK_SKEW_SECONDS, exp: now + JWT_SECONDS };
  const content = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}`;
  const signature = sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url");
  return `${content}.${signature}`;
}

export interface InstallationClient {
  readonly request: (path: string, token: string, init?: RequestInit) => Promise<string>;
  /** Pide un permiso para ese único repositorio. Falla con `GithubError`. */
  readonly grant: (
    repo: InstalledRepository,
    permissions: Readonly<Record<string, "read" | "write">>,
  ) => Promise<string>;
  /** Comprueba para qué repositorio es el permiso y lo usa. Si algo falla, lo anula. */
  readonly use: <T>(
    repo: InstalledRepository,
    granted: string,
    run: (token: string, repository: GrantedRepository) => Promise<T>,
  ) => Promise<T>;
  /** Anula un permiso que no se va a usar más. */
  readonly discard: (token: string) => Promise<void>;
}

export function installationClient(key: AppKey): InstallationClient {
  const { fetch: fetchImpl = fetch } = key;
  const request = (path: string, token: string, init: RequestInit = {}) =>
    githubRequest(fetchImpl, new URL(path, API), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${token}`,
        "x-github-api-version": API_VERSION,
      },
    });

  const discard = async (token: string) => {
    try {
      await request("/installation/token", token, { method: "DELETE" });
    } catch {
      // Caduca solo en una hora.
    }
  };

  return {
    request,
    discard,
    grant: ({ installationId, githubId }, permissions) =>
      request(`/app/installations/${installationId}/access_tokens`, appToken(key), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repository_ids: [githubId], permissions }),
      }),
    use: async ({ githubId }, granted, run) => {
      const { token, repositories } = parse(Granted, granted);
      try {
        const [repository] = repositories;
        if (repository?.id !== githubId) throw new GithubError("bad_response");
        return await run(token, repository);
      } catch (error) {
        await discard(token);
        throw error;
      }
    },
  };
}
