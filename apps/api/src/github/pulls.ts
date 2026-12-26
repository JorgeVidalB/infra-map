import { type Static, type TSchema, Type } from "typebox";

import { GithubError, Id, parse } from "./http.ts";
import { type AppKey, installationClient, type InstalledRepository } from "./installation.ts";

// Lo común a todo lo que se propone con un PR (ADR-060 y ADR-061). Usa la segunda GitHub App, la única que
// puede escribir. Aquí se garantiza que siempre sea en una rama nueva `infra-map/…`; la única excepción es
// llenar un repositorio vacío, en `starter.ts` (ADR-063).

export const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
export const Sha = Type.String({ pattern: COMMIT_PATTERN.source });

/** Rama de una propuesta. */
export const proposalBranch = (proposalId: string) => `infra-map/${proposalId}`;

/** Con `disabled`, GitHub ya no nos da permiso en ese repositorio. */
export type PullState = "open" | "merged" | "closed" | "disabled";

const CreatedPull = Type.Object({ number: Id });
const Pull = Type.Object({
  state: Type.Union([Type.Literal("open"), Type.Literal("closed")]),
  merged: Type.Boolean(),
});

export const rejectedWith = (error: unknown, statuses: readonly number[]) =>
  error instanceof GithubError && error.status !== undefined && statuses.includes(error.status);

/** Un texto como código: GitHub no lo interpreta, así que no puede mencionar a nadie ni poner enlaces. */
export const quoted = (text: string) => `\`${text.replaceAll(/[`\p{C}\s]+/gu, " ").trim()}\``;

/** Texto de un archivo en base64, o nada si es demasiado grande o no es UTF-8. */
export function decodeText(
  file: { readonly encoding: string; readonly size: number; readonly content: string },
  maxBytes: number,
): string | undefined {
  if (file.encoding !== "base64" || file.size > maxBytes) return undefined;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    return decoder.decode(Buffer.from(file.content, "base64"));
  } catch {
    return undefined;
  }
}

/** Un repositorio con permiso para trabajar en él. */
export interface OpenedRepository {
  /** Nombre, sin el dueño. */
  readonly name: string;
  /** Rama por defecto. */
  readonly base: string;
  /** Pide una ruta del repositorio (`/pulls`). */
  readonly get: <T extends TSchema>(schema: T, path: string) => Promise<Static<T>>;
  readonly send: (method: "POST" | "PUT" | "PATCH", path: string, body: object) => Promise<string>;
  /** Último commit de la rama por defecto. */
  readonly lastCommit: () => Promise<string>;
  /**
   * Crea la rama desde `commit`, llama a `write` y abre el PR. Falla si la rama ya existe, sin tocarla; si
   * algo sale mal después de crearla, la borra.
   */
  readonly openPull: (pull: {
    readonly id: string;
    readonly commit: string;
    readonly title: string;
    readonly body: string;
    readonly write?: (branch: string) => Promise<unknown>;
  }) => Promise<number>;
}

export interface PullClient {
  /** Pide permiso y trabaja con él. Nada si GitHub ya no lo da. */
  readonly withPermission: <T>(
    repo: InstalledRepository,
    permissions: Readonly<Record<string, "read" | "write">>,
    run: (repository: OpenedRepository) => Promise<T>,
  ) => Promise<T | undefined>;
  readonly stateOf: (repo: InstalledRepository, number: number) => Promise<PullState>;
  /** Cómo están varios PR con un solo permiso, sin los que no existen. Nada si GitHub ya no lo da. */
  readonly statesOf: PullReader["statesOf"];
}

export interface PullReader {
  readonly statesOf: (
    repo: InstalledRepository,
    numbers: readonly number[],
  ) => Promise<ReadonlyMap<number, "open" | "merged" | "closed"> | undefined>;
}

const Commit = Type.Object({ tree: Type.Object({ sha: Sha }) });
const Created = Type.Object({ sha: Sha });

/** Árbol de un commit. */
export async function treeOf({ get }: OpenedRepository, commit: string): Promise<string> {
  return (await get(Commit, `/git/commits/${commit}`)).tree.sha;
}

/**
 * Un solo commit sobre `parent` con todos los archivos. Hasta crear la rama, nada de esto se ve en el
 * repositorio.
 */
export async function commitFiles(
  repository: OpenedRepository,
  parent: string,
  message: string,
  files: readonly {
    readonly path: string;
    readonly mode: "100644" | "100755";
    readonly text: string;
  }[],
): Promise<string> {
  const tree = await repository.send("POST", "/git/trees", {
    base_tree: await treeOf(repository, parent),
    tree: files.map(({ path, mode, text }) => ({ path, mode, type: "blob", content: text })),
  });
  const commit = await repository.send("POST", "/git/commits", {
    message,
    tree: parse(Created, tree).sha,
    parents: [parent],
  });
  return parse(Created, commit).sha;
}

async function pullState({ get }: OpenedRepository, number: number) {
  const pull = await get(Pull, `/pulls/${number}`);
  return pull.merged ? "merged" : pull.state;
}

export function pullClient(key: AppKey): PullClient {
  const { request, grant, use, discard } = installationClient(key);

  const opened = (token: string, fullName: string, base: string): OpenedRepository => {
    const root = `/repos/${fullName}`;
    const send = (method: "POST" | "PUT" | "PATCH", path: string, body: object) =>
      request(root + path, token, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    return {
      name: fullName.slice(fullName.indexOf("/") + 1),
      base,
      send,
      get: async (schema, path) => parse(schema, await request(root + path, token)),
      lastCommit: async () => {
        const ref = encodeURIComponent(`heads/${base}`);
        const text = await request(`${root}/commits/${ref}`, token, {
          headers: { accept: "application/vnd.github.sha" },
        });
        if (!COMMIT_PATTERN.test(text)) throw new GithubError("bad_response");
        return text;
      },
      openPull: async ({ id, commit, title, body, write }) => {
        const branch = proposalBranch(id);
        await send("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha: commit });
        try {
          await write?.(branch);
          const pull = await send("POST", "/pulls", { title, body, head: branch, base });
          return parse(CreatedPull, pull).number;
        } catch (error) {
          try {
            await request(`${root}/git/refs/heads/${branch}`, token, { method: "DELETE" });
          } catch {
            // Queda una rama suelta, sin efecto en el proyecto.
          }
          throw error;
        }
      },
    };
  };

  const withPermission: PullClient["withPermission"] = async (repo, permissions, run) => {
    let granted: string;
    try {
      granted = await grant(repo, permissions);
    } catch (error) {
      // Quitaron la app o el repositorio, la suspendieron o no tiene los permisos.
      if (rejectedWith(error, [403, 404, 422])) return undefined;
      throw error;
    }
    return use(repo, granted, async (token, { full_name: name, default_branch: base }) => {
      const result = await run(opened(token, name, base));
      await discard(token);
      return result;
    });
  };

  const read = { pull_requests: "read", metadata: "read" } as const;
  return {
    withPermission,
    stateOf: async (repo, number) =>
      (await withPermission<PullState>(repo, read, (repository) =>
        pullState(repository, number),
      )) ?? "disabled",
    statesOf: (repo, numbers) =>
      withPermission(repo, read, async (repository) => {
        const states = await Promise.all(
          numbers.map(async (number) => {
            try {
              return [[number, await pullState(repository, number)] as const];
            } catch (error) {
              if (rejectedWith(error, [404])) return [];
              throw error;
            }
          }),
        );
        return new Map(states.flat());
      }),
  };
}
