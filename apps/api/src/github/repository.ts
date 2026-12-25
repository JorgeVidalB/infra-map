import { type KeyObject, sign } from "node:crypto";

import { Type } from "typebox";

import { API, API_VERSION, githubRequest, GithubError, Id, parse } from "./http.ts";

// Leer el código de un repositorio conectado (ADR-051, G3 y G4, y ADR-056). La clave privada de la app
// solo se usa aquí, para pedir un permiso de lectura limitado a un repositorio, que caduca en una hora.
// Referencia: https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app

const TIMEOUT_MS = 20_000;
// GitHub admite 10 minutos como mucho, y pide restar un minuto por si los relojes no van iguales.
const JWT_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 60;

/** Lo que necesita un proceso para descargar el último commit. */
export interface RepositoryAccess {
  readonly token: string;
  /** Nombre actual, aunque se haya renombrado después de conectarlo. */
  readonly fullName: string;
  /** Último commit de la rama por defecto. */
  readonly commit: string;
}

/** `no_access`: quitaron la app o el repositorio. `suspended`: la app está en pausa en esa cuenta. */
export type OpenProblem = "no_access" | "suspended" | "empty" | "github";

export type OpenResult =
  | ({ readonly ok: true } & RepositoryAccess)
  | { readonly ok: false; readonly problem: OpenProblem };

export interface RepositoryOpener {
  readonly open: (repo: { installationId: number; githubId: number }) => Promise<OpenResult>;
  /** Anula un permiso que no se va a usar. */
  readonly discard: (token: string) => Promise<void>;
}

const Access = Type.Object({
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

const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

function appToken(clientId: string, privateKey: KeyObject): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: clientId, iat: now - CLOCK_SKEW_SECONDS, exp: now + JWT_SECONDS };
  const content = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}`;
  const signature = sign("RSA-SHA256", Buffer.from(content), privateKey).toString("base64url");
  return `${content}.${signature}`;
}

/** Qué significa que GitHub rechace una petición con `status`. */
function problemOf(error: unknown, byStatus: Record<number, OpenProblem>): OpenProblem {
  if (!(error instanceof GithubError)) throw error;
  return (error.status === undefined ? undefined : byStatus[error.status]) ?? "github";
}

export function repositoryOpener({
  clientId,
  privateKey,
  fetch: fetchImpl = fetch,
}: {
  clientId: string;
  privateKey: KeyObject;
  fetch?: typeof fetch | undefined;
}): RepositoryOpener {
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

  const lastCommit = async (token: string, fullName: string, branch: string) => {
    const ref = encodeURIComponent(`heads/${branch}`);
    const text = await request(`/repos/${fullName}/commits/${ref}`, token, {
      headers: { accept: "application/vnd.github.sha" },
    });
    if (!COMMIT_PATTERN.test(text)) throw new GithubError("bad_response");
    return text;
  };

  return {
    discard,
    open: async ({ installationId, githubId }) => {
      let text: string;
      try {
        text = await request(
          `/app/installations/${installationId}/access_tokens`,
          appToken(clientId, privateKey),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              repository_ids: [githubId],
              permissions: { contents: "read", metadata: "read" },
            }),
          },
        );
      } catch (error) {
        // Suspendieron la app, la desinstalaron o quitaron el repositorio. Un 401 es cosa nuestra: la
        // clave de la app no vale.
        const problem = problemOf(error, { 403: "suspended", 404: "no_access", 422: "no_access" });
        return { ok: false, problem };
      }
      let token: string | undefined;
      try {
        const access = parse(Access, text);
        ({ token } = access);
        const [repo] = access.repositories;
        if (repo?.id !== githubId) throw new GithubError("bad_response");
        const commit = await lastCommit(token, repo.full_name, repo.default_branch);
        return { ok: true, token, fullName: repo.full_name, commit };
      } catch (error) {
        if (token !== undefined) await discard(token);
        // Un repositorio sin commits responde 409; sin la rama por defecto, 404 o 422.
        return {
          ok: false,
          problem: problemOf(error, { 404: "empty", 409: "empty", 422: "empty" }),
        };
      }
    },
  };
}
