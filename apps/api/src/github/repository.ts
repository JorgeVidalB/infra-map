import { GithubError } from "./http.ts";
import { type AppKey, installationClient, type InstalledRepository } from "./installation.ts";

// Leer el código de un repositorio conectado (ADR-051, G3, y ADR-056).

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
  readonly open: (repo: InstalledRepository) => Promise<OpenResult>;
  /** Anula un permiso que no se va a usar. */
  readonly discard: (token: string) => Promise<void>;
}

const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** Qué significa que GitHub rechace una petición con `status`. */
function problemOf(error: unknown, byStatus: Record<number, OpenProblem>): OpenProblem {
  if (!(error instanceof GithubError)) throw error;
  return (error.status === undefined ? undefined : byStatus[error.status]) ?? "github";
}

export function repositoryOpener(key: AppKey): RepositoryOpener {
  const { request, grant, use, discard } = installationClient(key);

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
    open: async (repo) => {
      let granted: string;
      try {
        granted = await grant(repo, { contents: "read", metadata: "read" });
      } catch (error) {
        // Suspendieron la app, la desinstalaron o quitaron el repositorio. Un 401 es cosa nuestra: la
        // clave de la app no vale.
        const problem = problemOf(error, { 403: "suspended", 404: "no_access", 422: "no_access" });
        return { ok: false, problem };
      }
      try {
        return await use(repo, granted, async (token, { full_name: fullName, default_branch }) => {
          const commit = await lastCommit(token, fullName, default_branch);
          return { ok: true, token, fullName, commit };
        });
      } catch (error) {
        // Un repositorio sin commits responde 409; sin la rama por defecto, 404 o 422.
        return {
          ok: false,
          problem: problemOf(error, { 404: "empty", 409: "empty", 422: "empty" }),
        };
      }
    },
  };
}
