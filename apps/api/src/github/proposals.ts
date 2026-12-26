import { editOverride, type MapEdit, OVERRIDE_MAX_BYTES } from "@infra-map/override";
import { Type } from "typebox";

import type { AppKey, InstalledRepository } from "./installation.ts";
import {
  decodeText,
  type OpenedRepository,
  pullClient,
  type PullState,
  quoted,
  rejectedWith,
  Sha,
} from "./pulls.ts";

// Proponer cambios del mapa con un PR (ADR-060). GitHub no limita el permiso a un archivo: que aquí solo se
// escriba `.infra-map.yaml` lo garantiza este código.
// Referencia: https://docs.github.com/en/rest/repos/contents

const FILE = ".infra-map.yaml";
const COMMIT_MESSAGE = "docs: corregir el mapa del proyecto";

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
  sha: Sha,
});

const failed = (problem: ProposeProblem): ProposeResult => ({ ok: false, problem });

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

async function readFile({ get }: OpenedRepository, commit: string) {
  try {
    return await get(Content, `/contents/${FILE}?ref=${commit}`);
  } catch (error) {
    // No existe el archivo, o ya no existe ese commit.
    if (rejectedWith(error, [404])) return undefined;
    throw error;
  }
}

async function proposeIn(
  repository: OpenedRepository,
  proposal: NewProposal,
): Promise<ProposeResult> {
  const { id, edits, mapCommit } = proposal;
  const head = await repository.lastCommit();
  const file = await readFile(repository, head);
  if (mapCommit !== undefined && mapCommit !== head) {
    const seen = await readFile(repository, mapCommit);
    if (seen?.sha !== file?.sha) return failed("map_outdated");
  }
  const current = file === undefined ? undefined : decodeText(file, OVERRIDE_MAX_BYTES);
  if (file !== undefined && current === undefined) return failed("invalid_file");
  const edited = editOverride(current, edits);
  if (!edited.ok) return failed(edited.reason);
  if (edited.text === current) return failed("no_changes");
  const number = await repository.openPull({
    id,
    commit: head,
    title: COMMIT_MESSAGE,
    body: pullBody(proposal),
    write: (branch) =>
      repository.send("PUT", `/contents/${FILE}`, {
        message: COMMIT_MESSAGE,
        content: Buffer.from(edited.text).toString("base64"),
        branch,
        ...(file === undefined ? {} : { sha: file.sha }),
      }),
  });
  return { ok: true, number };
}

export function mapProposer(key: AppKey): Proposer {
  const { withPermission, stateOf } = pullClient(key);
  return {
    stateOf,
    propose: async (repo, proposal) => {
      const result = await withPermission<ProposeResult>(
        repo,
        { contents: "write", pull_requests: "write", metadata: "read" },
        (repository) => proposeIn(repository, proposal),
      );
      return result ?? failed("editing_disabled");
    },
  };
}
