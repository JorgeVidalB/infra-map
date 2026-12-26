import { createHash } from "node:crypto";

import { type ProjectPieces, renderProject } from "@infra-map/templates/project";
import { Type } from "typebox";

import { parse } from "./http.ts";
import type { AppKey, InstalledRepository } from "./installation.ts";
import { commitFiles, type OpenedRepository, pullClient, rejectedWith, Sha } from "./pulls.ts";

// Los primeros archivos de un proyecto (ADR-063). Es lo único que se escribe en una rama principal, y solo si
// el repositorio está vacío: GitHub no deja abrir un PR hasta que tiene un commit.

/**
 * GitHub exige que el primer commit de un repositorio vacío sea de un solo archivo. Este texto es fijo para
 * reconocerlo si algo falla antes del segundo, y poder seguir.
 */
export const FIRST_README = "Infra Map está creando los archivos de este proyecto.\n";

export type StartProblem = "editing_disabled" | "repository_not_empty";
export type StartResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: StartProblem };

export interface ProjectStarter {
  /** Falla con `GithubError` si GitHub no contesta o rechaza algo; se puede repetir. */
  readonly start: (repo: InstalledRepository, pieces: ProjectPieces) => Promise<StartResult>;
}

const Written = Type.Object({ commit: Type.Object({ sha: Sha }) });
const Commit = Type.Object({
  tree: Type.Object({ sha: Sha }),
  parents: Type.Array(Type.Object({ sha: Sha })),
});
const Tree = Type.Object({
  truncated: Type.Boolean(),
  tree: Type.Array(Type.Object({ path: Type.String(), sha: Sha })),
});

const blobSha = (text: string) => {
  const content = Buffer.from(text);
  return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
};

/** Último commit, o nada si no hay ninguno. */
async function lastCommitOf(repository: OpenedRepository): Promise<string | undefined> {
  try {
    return await repository.lastCommit();
  } catch (error) {
    if (rejectedWith(error, [409])) return undefined;
    throw error;
  }
}

async function writeFirst(repository: OpenedRepository): Promise<string> {
  const written = await repository.send("PUT", "/contents/README.md", {
    message: "chore: empezar el proyecto",
    content: Buffer.from(FIRST_README).toString("base64"),
  });
  return parse(Written, written).commit.sha;
}

/** Si en `commit` solo está nuestro primer archivo, y no hay nada antes. */
async function hasOnlyFirst({ get }: OpenedRepository, commit: string): Promise<boolean> {
  const { tree, parents } = await get(Commit, `/git/commits/${commit}`);
  if (parents.length > 0) return false;
  const listed = await get(Tree, `/git/trees/${tree.sha}`);
  const [file, ...rest] = listed.tree;
  return (
    !listed.truncated &&
    rest.length === 0 &&
    file?.path === "README.md" &&
    file.sha === blobSha(FIRST_README)
  );
}

export function projectStarter(key: AppKey): ProjectStarter {
  const { withPermission } = pullClient(key);
  return {
    start: async (repo, pieces) => {
      const result = await withPermission<StartResult>(
        repo,
        { contents: "write", metadata: "read" },
        async (repository) => {
          const first = (await lastCommitOf(repository)) ?? (await writeFirst(repository));
          // También tras escribirlo: alguien pudo subir código a la vez.
          if (!(await hasOnlyFirst(repository, first))) {
            return { ok: false, problem: "repository_not_empty" };
          }
          const files = renderProject(repository.name, pieces).map(({ path, text }) => ({
            path,
            mode: "100644" as const,
            text,
          }));
          const commit = await commitFiles(
            repository,
            first,
            "feat: crear el proyecto con infra map",
            files,
          );
          const branch = repository.base.split("/").map(encodeURIComponent).join("/");
          try {
            // Sin forzar: si la rama avanzó, GitHub lo rechaza y no se pierde nada.
            await repository.send("PATCH", `/git/refs/heads/${branch}`, {
              sha: commit,
              force: false,
            });
          } catch (error) {
            if (rejectedWith(error, [422])) return { ok: false, problem: "repository_not_empty" };
            throw error;
          }
          return { ok: true };
        },
      );
      return result ?? { ok: false, problem: "editing_disabled" };
    },
  };
}
