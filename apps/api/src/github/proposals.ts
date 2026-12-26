import { editOverride, type MapEdit, OVERRIDE_MAX_BYTES } from "@infra-map/override";
import { type Static, Type } from "typebox";

import { GithubError, Id, parse } from "./http.ts";
import { type AppKey, installationClient, type InstalledRepository } from "./installation.ts";

// Proponer cambios del mapa con un PR (ADR-060). Usa la segunda GitHub App, la única que puede escribir.
// GitHub no limita su permiso a un archivo ni a una rama: eso lo garantiza este archivo, que solo escribe
// `.infra-map.yaml` y solo en una rama nueva `infra-map/…`. Nunca toca una rama que ya exista.
// Referencia: https://docs.github.com/en/rest/repos/contents

const FILE = ".infra-map.yaml";
const COMMIT_MESSAGE = "docs: corregir el mapa del proyecto";
const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** Rama de una propuesta. */
export const proposalBranch = (proposalId: string) => `infra-map/${proposalId}`;

export interface NewProposal {
  readonly id: string;
  readonly edits: readonly MapEdit[];
  /** Commit del mapa que veía la persona; vacío si lo subió la CLI. */
  readonly mapCommit: string | undefined;
  /** Cómo se llamaba cada pieza en ese mapa, por id. */
  readonly names: ReadonlyMap<string, string>;
}

/** Por qué no se creó el PR. En el repositorio no queda nada. */
export type ProposeProblem =
  | "editing_disabled"
  | "map_outdated"
  | "invalid_edit"
  | "invalid_file"
  | "no_changes";

export type ProposeResult =
  | { readonly ok: true; readonly number: number }
  | { readonly ok: false; readonly problem: ProposeProblem };

/** Con `disabled`, GitHub ya no nos da permiso en ese repositorio. */
export type PullState = "open" | "merged" | "closed" | "disabled";

export interface Proposer {
  /** Falla con `GithubError` si GitHub no contesta o rechaza el PR. */
  readonly propose: (repo: InstalledRepository, proposal: NewProposal) => Promise<ProposeResult>;
  readonly stateOf: (repo: InstalledRepository, number: number) => Promise<PullState>;
}

const Content = Type.Object({
  type: Type.Literal("file"),
  encoding: Type.String(),
  size: Type.Integer({ minimum: 0 }),
  content: Type.String(),
  sha: Type.String({ pattern: COMMIT_PATTERN.source }),
});
const CreatedPull = Type.Object({ number: Id });
const Pull = Type.Object({
  state: Type.Union([Type.Literal("open"), Type.Literal("closed")]),
  merged: Type.Boolean(),
});

const rejectedWith = (error: unknown, statuses: readonly number[]) =>
  error instanceof GithubError && error.status !== undefined && statuses.includes(error.status);

const failed = (problem: ProposeProblem): ProposeResult => ({ ok: false, problem });

/** Texto del archivo, o nada si es demasiado grande o no es UTF-8. */
function decode({ encoding, size, content }: Static<typeof Content>): string | undefined {
  if (encoding !== "base64" || size > OVERRIDE_MAX_BYTES) return undefined;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    return decoder.decode(Buffer.from(content, "base64"));
  } catch {
    return undefined;
  }
}

/** Un nombre como código: GitHub no lo interpreta, así que no puede mencionar a nadie ni poner enlaces. */
const quoted = (name: string) => `\`${name.replaceAll(/[`\p{C}\s]+/gu, " ").trim()}\``;

/** Qué se hace con cada pieza. Sin las descripciones: se ven en los archivos del PR. */
function describe(edit: MapEdit, names: ReadonlyMap<string, string>): string {
  const piece = `- ${quoted(names.get(edit.id) ?? edit.id)}`;
  if ("hide" in edit) return `${piece}: se oculta.`;
  const changes = [
    ...(edit.name === undefined ? [] : [`pasa a llamarse ${quoted(edit.name)}`]),
    ...(edit.description === undefined ? [] : ["cambia su descripción"]),
  ];
  return `${piece}: ${changes.join(" y ")}.`;
}

const pullBody = ({ edits, names }: NewProposal) =>
  [
    `Propuesta hecha desde Infra Map. Solo cambia \`${FILE}\`: no toca el código.`,
    "",
    ...edits.map((edit) => describe(edit, names)),
    "",
    "El mapa se actualiza al aceptar este PR.",
  ].join("\n");

export function mapProposer(key: AppKey): Proposer {
  const { request, grant, use, discard } = installationClient(key);

  const send = (method: string, path: string, token: string, body: object) =>
    request(path, token, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const lastCommit = async (token: string, name: string, branch: string) => {
    const ref = encodeURIComponent(`heads/${branch}`);
    const text = await request(`/repos/${name}/commits/${ref}`, token, {
      headers: { accept: "application/vnd.github.sha" },
    });
    if (!COMMIT_PATTERN.test(text)) throw new GithubError("bad_response");
    return text;
  };

  const readFile = async (token: string, name: string, commit: string) => {
    try {
      const text = await request(`/repos/${name}/contents/${FILE}?ref=${commit}`, token);
      return parse(Content, text);
    } catch (error) {
      // No existe el archivo, o ya no existe ese commit.
      if (rejectedWith(error, [404])) return undefined;
      throw error;
    }
  };

  /** Pide permiso y trabaja con él. Nada si GitHub ya no lo da. */
  const withPermission = async <T>(
    repo: InstalledRepository,
    permissions: Readonly<Record<string, "read" | "write">>,
    run: (token: string, name: string, branch: string) => Promise<T>,
  ): Promise<T | undefined> => {
    let granted: string;
    try {
      granted = await grant(repo, permissions);
    } catch (error) {
      // Quitaron la app o el repositorio, la suspendieron o no tiene los permisos.
      if (rejectedWith(error, [403, 404, 422])) return undefined;
      throw error;
    }
    return use(repo, granted, async (token, { full_name: name, default_branch: branch }) => {
      const result = await run(token, name, branch);
      await discard(token);
      return result;
    });
  };

  return {
    propose: async (repo, proposal) => {
      const { id, edits, mapCommit } = proposal;
      const result = await withPermission<ProposeResult>(
        repo,
        { contents: "write", pull_requests: "write", metadata: "read" },
        async (token, name, base) => {
          const head = await lastCommit(token, name, base);
          const file = await readFile(token, name, head);
          if (mapCommit !== undefined && mapCommit !== head) {
            const seen = await readFile(token, name, mapCommit);
            if (seen?.sha !== file?.sha) return failed("map_outdated");
          }
          const current = file === undefined ? undefined : decode(file);
          if (file !== undefined && current === undefined) return failed("invalid_file");
          const edited = editOverride(current, edits);
          if (!edited.ok) return failed(edited.reason);
          if (edited.text === current) return failed("no_changes");

          const branch = proposalBranch(id);
          // Falla si la rama ya existe: nunca se escribe en una que no sea nueva.
          await send("POST", `/repos/${name}/git/refs`, token, {
            ref: `refs/heads/${branch}`,
            sha: head,
          });
          try {
            await send("PUT", `/repos/${name}/contents/${FILE}`, token, {
              message: COMMIT_MESSAGE,
              content: Buffer.from(edited.text).toString("base64"),
              branch,
              ...(file === undefined ? {} : { sha: file.sha }),
            });
            const pull = await send("POST", `/repos/${name}/pulls`, token, {
              title: COMMIT_MESSAGE,
              body: pullBody(proposal),
              head: branch,
              base,
            });
            return { ok: true, number: parse(CreatedPull, pull).number };
          } catch (error) {
            try {
              await request(`/repos/${name}/git/refs/heads/${branch}`, token, { method: "DELETE" });
            } catch {
              // Queda una rama suelta, sin efecto en el proyecto.
            }
            throw error;
          }
        },
      );
      return result ?? failed("editing_disabled");
    },

    stateOf: async (repo, number) => {
      const state = await withPermission<PullState>(
        repo,
        { pull_requests: "read", metadata: "read" },
        async (token, name) => {
          const pull = parse(Pull, await request(`/repos/${name}/pulls/${number}`, token));
          return pull.merged ? "merged" : pull.state;
        },
      );
      return state ?? "disabled";
    },
  };
}
