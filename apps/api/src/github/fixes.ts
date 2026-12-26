import type { FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { Type } from "typebox";

import { parse } from "./http.ts";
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

// Arreglar avisos con un PR (ADR-061). Aquí se leen los archivos del aviso y se escribe el resultado; qué
// cambia lo calcula un proceso aislado y lo comprueba `jobs/fixes.ts`.
// Referencia: https://docs.github.com/en/rest/git/trees

/** Lo mismo que lee el analizador de un archivo de código. */
const FILE_MAX_BYTES = 256 * 1024;

/** Un archivo normal en un commit. Los enlaces simbólicos y los submódulos no cuentan. */
export interface Blob {
  readonly sha: string;
  readonly mode: "100644" | "100755";
}

export type PrepareResult =
  | {
      readonly ok: true;
      /** Último commit: de él sale la rama. */
      readonly commit: string;
      readonly blobs: ReadonlyMap<string, Blob>;
    }
  | { readonly ok: false; readonly problem: "editing_disabled" | "map_outdated" };

export interface FixedFile {
  readonly path: string;
  readonly mode: Blob["mode"];
  readonly text: string;
  readonly lines: readonly number[];
}

export interface NewFix {
  readonly id: string;
  readonly ruleId: FixableRuleId;
  readonly commit: string;
  readonly files: readonly FixedFile[];
  /** Lugares del mismo aviso que hay que arreglar a mano. */
  readonly pending: readonly { readonly path: string; readonly lines: readonly number[] }[];
}

/** Todo falla con `GithubError` si GitHub no contesta o rechaza algo. */
export interface Fixer {
  /** Busca esos archivos y comprueba que son los mismos que cuando se hizo el mapa. */
  readonly prepare: (
    repo: InstalledRepository,
    request: { readonly mapCommit: string; readonly paths: readonly string[] },
  ) => Promise<PrepareResult>;
  /** Texto de cada archivo, por su `sha`; faltan los que no son texto o son grandes. */
  readonly read: (
    repo: InstalledRepository,
    shas: readonly string[],
  ) => Promise<ReadonlyMap<string, string> | "editing_disabled">;
  /** Abre el PR y devuelve su número. */
  readonly propose: (
    repo: InstalledRepository,
    fix: NewFix,
  ) => Promise<number | "editing_disabled">;
  readonly stateOf: (repo: InstalledRepository, number: number) => Promise<PullState>;
}

const Commit = Type.Object({ tree: Type.Object({ sha: Sha }) });
const Tree = Type.Object({
  truncated: Type.Boolean(),
  tree: Type.Array(Type.Object({ path: Type.String(), mode: Type.String(), sha: Sha })),
});
const BlobContent = Type.Object({
  encoding: Type.String(),
  size: Type.Integer({ minimum: 0 }),
  content: Type.String(),
});
const Created = Type.Object({ sha: Sha });

const parseSha = (text: string) => parse(Created, text).sha;

interface PullText {
  readonly title: string;
  readonly change: string;
  /** Qué puede dejar de funcionar. */
  readonly test: string;
}

const TEXTS: Readonly<Record<FixableRuleId, PullText>> = {
  "security/cookie-without-httponly": {
    title: "fix: proteger la cookie de sesión de los programas de la página",
    change: "Activa `httpOnly` en la cookie de sesión: ningún programa de la página podrá leerla.",
    test: "Entra y sal de la aplicación. Si la página leía esa cookie, esa parte dejará de funcionar.",
  },
  "security/cookie-without-secure": {
    title: "fix: enviar la cookie de sesión solo cifrada",
    change: "Activa `secure` en la cookie de sesión: solo viajará por https.",
    test: "Entra en la aplicación con https. Sin https, la sesión no se guardará.",
  },
  "security/django-insecure-cookie": {
    title: "fix: activar la protección de las cookies",
    change: "Activa los ajustes de Django que protegen las cookies.",
    test: "Entra en la aplicación y envía un formulario, con https. Sin https, puede que no se pueda entrar.",
  },
  "security/tls-verification-disabled": {
    title: "fix: comprobar el certificado en las conexiones seguras",
    change: "Vuelve a comprobar con quién se conecta la aplicación.",
    test: "Prueba lo que usa esa conexión. Si el otro servicio tiene un certificado propio, fallará hasta añadirlo a los de confianza.",
  },
};

const place = ({ path, lines }: { path: string; lines: readonly number[] }) =>
  `- ${quoted(path)}, ${lines.length === 1 ? "línea" : "líneas"} ${lines.join(", ")}`;

function pullBody({ ruleId, files, pending }: NewFix): string {
  const { change, test } = TEXTS[ruleId];
  return [
    "Propuesta hecha desde Infra Map.",
    "",
    change,
    "",
    ...files.map(place),
    ...(pending.length === 0
      ? []
      : ["", "**Quedan por arreglar a mano:**", "", ...pending.map(place)]),
    "",
    `**Antes de aceptar:** Infra Map no ha ejecutado la aplicación. ${test}`,
  ].join("\n");
}

async function treeOf({ get }: OpenedRepository, commit: string): Promise<string> {
  return (await get(Commit, `/git/commits/${commit}`)).tree.sha;
}

/** Nada que empiece por punto: ni workflows ni configuración, aunque lo pida un mapa hecho a propósito. */
const hidden = (path: string) => path.split("/").some((part) => part.startsWith("."));

/** Los archivos normales de un commit que están en `paths`. */
async function blobsAt(
  repository: OpenedRepository,
  commit: string,
  paths: readonly string[],
): Promise<Map<string, Blob>> {
  const root = await treeOf(repository, commit);
  // En un repositorio enorme la lista llega cortada: lo que falte se trata como si no estuviera.
  const { tree } = await repository.get(Tree, `/git/trees/${root}?recursive=1`);
  const wanted = new Set(paths.filter((path) => !hidden(path)));
  const blobs = new Map<string, Blob>();
  for (const { path, mode, sha } of tree) {
    if (wanted.has(path) && (mode === "100644" || mode === "100755"))
      blobs.set(path, { sha, mode });
  }
  return blobs;
}

async function prepareIn(
  repository: OpenedRepository,
  { mapCommit, paths }: { mapCommit: string; paths: readonly string[] },
): Promise<PrepareResult> {
  const commit = await repository.lastCommit();
  const blobs = await blobsAt(repository, commit, paths);
  if (commit !== mapCommit) {
    let seen: Map<string, Blob>;
    try {
      seen = await blobsAt(repository, mapCommit, paths);
    } catch (error) {
      // Ese commit ya no está: reescribieron la historia.
      if (rejectedWith(error, [404, 422])) return { ok: false, problem: "map_outdated" };
      throw error;
    }
    if (paths.some((path) => seen.get(path)?.sha !== blobs.get(path)?.sha)) {
      return { ok: false, problem: "map_outdated" };
    }
  }
  return { ok: true, commit, blobs };
}

async function proposeIn(repository: OpenedRepository, fix: NewFix): Promise<number> {
  const { title } = TEXTS[fix.ruleId];
  const { send } = repository;
  // Un solo commit con todos los archivos. Hasta crear la rama, nada de esto se ve en el repositorio.
  const tree = await send("POST", "/git/trees", {
    base_tree: await treeOf(repository, fix.commit),
    tree: fix.files.map(({ path, mode, text }) => ({ path, mode, type: "blob", content: text })),
  });
  const commit = await send("POST", "/git/commits", {
    message: title,
    tree: parseSha(tree),
    parents: [fix.commit],
  });
  return repository.openPull({ id: fix.id, commit: parseSha(commit), title, body: pullBody(fix) });
}

export function alertFixer(key: AppKey): Fixer {
  const { withPermission, stateOf } = pullClient(key);
  return {
    stateOf,
    prepare: async (repo, request) => {
      const result = await withPermission(
        repo,
        { contents: "read", metadata: "read" },
        (repository) => prepareIn(repository, request),
      );
      return result ?? { ok: false, problem: "editing_disabled" };
    },
    read: async (repo, shas) => {
      const texts = await withPermission(
        repo,
        { contents: "read", metadata: "read" },
        async ({ get }) => {
          const files = await Promise.all(
            shas.map(async (sha) => {
              const text = decodeText(await get(BlobContent, `/git/blobs/${sha}`), FILE_MAX_BYTES);
              return [sha, text] as const;
            }),
          );
          return new Map(
            files.filter((file): file is readonly [string, string] => file[1] !== undefined),
          );
        },
      );
      return texts ?? "editing_disabled";
    },
    propose: async (repo, fix) => {
      const number = await withPermission(
        repo,
        { contents: "write", pull_requests: "write", metadata: "read" },
        (repository) => proposeIn(repository, fix),
      );
      return number ?? "editing_disabled";
    },
  };
}
