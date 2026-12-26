import { JS_WORKSPACE_TEMPLATES, renderTemplate, type TemplateId } from "@infra-map/templates";
import { Type } from "typebox";

import { GithubError } from "./http.ts";
import type { AppKey, InstalledRepository } from "./installation.ts";
import {
  commitFiles,
  decodeText,
  type OpenedRepository,
  pullClient,
  type PullState,
  quoted,
  Sha,
  treeOf,
} from "./pulls.ts";

// Añadir una pieza nueva con un PR (ADR-062). Solo crea archivos de una plantilla nuestra, en una carpeta que
// no existe; el nombre y la carpeta llegan ya comprobados (`isPieceName` e `isPieceFolder`).

const PACKAGE_MAX_BYTES = 256 * 1024;

export interface PieceRequest {
  readonly template: TemplateId;
  readonly name: string;
  /** Carpeta que la contiene; vacía, la raíz. */
  readonly folder: string;
}

export type PieceProblem =
  | "editing_disabled"
  /** Ya hay algo con ese nombre, aunque sea con otras mayúsculas. */
  | "folder_taken"
  /** El proyecto agrupa sus piezas de JavaScript y esta no saldría en el mapa. */
  | "js_workspace";

export type PieceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problem: PieceProblem };

/** Todo falla con `GithubError` si GitHub no contesta o rechaza algo. */
export interface PieceCreator {
  /** Comprueba que se puede crear, sin escribir nada. */
  readonly check: (repo: InstalledRepository, piece: PieceRequest) => Promise<PieceResult<null>>;
  /** Abre el PR y devuelve su número. */
  readonly propose: (
    repo: InstalledRepository,
    piece: PieceRequest & { readonly id: string },
  ) => Promise<PieceResult<number>>;
  readonly stateOf: (repo: InstalledRepository, number: number) => Promise<PullState>;
}

const Tree = Type.Object({
  truncated: Type.Boolean(),
  tree: Type.Array(Type.Object({ path: Type.String(), type: Type.String(), sha: Sha })),
});
const BlobContent = Type.Object({
  encoding: Type.String(),
  size: Type.Integer({ minimum: 0 }),
  content: Type.String(),
});

/** Carpeta de la pieza en el repositorio. */
export const piecePath = ({ folder, name }: Pick<PieceRequest, "folder" | "name">) =>
  folder === "" ? name : `${folder}/${name}`;

async function entriesOf({ get }: OpenedRepository, tree: string) {
  const listed = await get(Tree, `/git/trees/${tree}`);
  // Sin la lista entera no se sabe si la carpeta existe.
  if (listed.truncated) throw new GithubError("bad_response");
  return listed.tree;
}
type Entries = Awaited<ReturnType<typeof entriesOf>>;

/** Si en esa carpeta se agrupan piezas de JavaScript (pnpm, npm o yarn). */
async function groupsPackages({ get }: OpenedRepository, entries: Entries): Promise<boolean> {
  if (entries.some(({ path }) => path === "pnpm-workspace.yaml")) return true;
  const manifest = entries.find(({ path, type }) => path === "package.json" && type === "blob");
  if (manifest === undefined) return false;
  const text = decodeText(await get(BlobContent, `/git/blobs/${manifest.sha}`), PACKAGE_MAX_BYTES);
  if (text === undefined) return false;
  try {
    const content: unknown = JSON.parse(text);
    return typeof content === "object" && content !== null && Object.hasOwn(content, "workspaces");
  } catch {
    return false;
  }
}

/** Baja carpeta a carpeta hasta donde irá la pieza. */
async function findProblem(
  repository: OpenedRepository,
  commit: string,
  piece: PieceRequest,
): Promise<PieceProblem | undefined> {
  const parts = piecePath(piece).split("/");
  const needsNoGroup = JS_WORKSPACE_TEMPLATES.has(piece.template);
  let tree = await treeOf(repository, commit);
  for (const [index, part] of parts.entries()) {
    // oxlint-disable-next-line no-await-in-loop -- cada carpeta sale de la anterior
    const entries = await entriesOf(repository, tree);
    // oxlint-disable-next-line no-await-in-loop -- igual
    if (needsNoGroup && (await groupsPackages(repository, entries))) return "js_workspace";
    // Windows y macOS no distinguen mayúsculas: `Web` y `web` serían la misma carpeta.
    const same = entries.filter(({ path }) => path.toLowerCase() === part.toLowerCase());
    if (same.length === 0) return undefined;
    const parent = same.find(({ path, type }) => path === part && type === "tree");
    if (index === parts.length - 1 || same.length > 1 || parent === undefined) {
      return "folder_taken";
    }
    tree = parent.sha;
  }
  return undefined;
}

/** Lo mismo que dice la web al elegirla (`screens/pieces.tsx`). */
const KINDS: Readonly<Record<TemplateId, string>> = {
  "web-react":
    "Una web con una pantalla de inicio, lista para cambiar. Hecha con React, Vite y TypeScript.",
  "api-go":
    "Un servicio que responde a peticiones, con una ruta para saber si funciona. Hecho en Go con Gin.",
  "api-python":
    "Un servicio que responde a peticiones, con una ruta para saber si funciona. Hecho en Python con FastAPI.",
};

function pullBody(piece: PieceRequest, paths: readonly string[]): string {
  const path = piecePath(piece);
  return [
    "Propuesta hecha desde Infra Map.",
    "",
    `**Qué añade:** ${KINDS[piece.template]}`,
    "",
    `Todo va en la carpeta nueva ${quoted(path)}. No cambia ningún archivo que ya exista.`,
    "",
    `**Qué falta:** la pieza queda en el código, pero no se publica sola en internet ni se conecta con las demás. Cómo arrancarla está en ${quoted(`${path}/README.md`)}.`,
    "",
    "**De quién es:** el código es tuyo. Puedes usarlo y cambiarlo sin condiciones ni citar a nadie (licencia MIT-0).",
    "",
    "El mapa la muestra al aceptar este PR.",
    "",
    "<details>",
    `<summary>Los ${paths.length} archivos nuevos, para quien programa</summary>`,
    "",
    ...paths.map((file) => `- ${quoted(file)}`),
    "",
    "</details>",
  ].join("\n");
}

export function pieceCreator(key: AppKey): PieceCreator {
  const { withPermission, stateOf } = pullClient(key);
  return {
    stateOf,
    check: async (repo, piece) => {
      const result = await withPermission<PieceResult<null>>(
        repo,
        { contents: "read", metadata: "read" },
        async (repository) => {
          const problem = await findProblem(repository, await repository.lastCommit(), piece);
          return problem === undefined ? { ok: true, value: null } : { ok: false, problem };
        },
      );
      return result ?? { ok: false, problem: "editing_disabled" };
    },
    propose: async (repo, { id, ...piece }) => {
      const result = await withPermission<PieceResult<number>>(
        repo,
        { contents: "write", pull_requests: "write", metadata: "read" },
        async (repository) => {
          const head = await repository.lastCommit();
          const problem = await findProblem(repository, head, piece);
          if (problem !== undefined) return { ok: false, problem };
          const files = renderTemplate(piece.template, piece.name).map(({ path, text }) => ({
            path: `${piecePath(piece)}/${path}`,
            mode: "100644" as const,
            text,
          }));
          const title = `feat: añadir ${piece.name}`;
          const commit = await commitFiles(repository, head, title, files);
          const body = pullBody(
            piece,
            files.map((file) => file.path),
          );
          return { ok: true, value: await repository.openPull({ id, commit, title, body }) };
        },
      );
      return result ?? { ok: false, problem: "editing_disabled" };
    },
  };
}
