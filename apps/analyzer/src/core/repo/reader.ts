/**
 * Acceso de solo lectura al repo analizado (ADR-009, ADR-012).
 *
 * El repo es entrada no confiable. Reglas que se aplican aquí, en un solo lugar:
 * - Se indexa una vez con límites de archivos, profundidad y tiempo; los detectores consultan
 *   el índice y solo pueden leer archivos indexados (sin rutas arbitrarias ni `..`).
 * - No se sigue ningún symlink, ni dentro ni fuera de la raíz; se abre con `O_NOFOLLOW`.
 * - Solo se leen archivos regulares (nada de FIFOs, sockets ni dispositivos) y con tamaño acotado.
 * - Nunca se ejecuta nada del repo: solo `readdir`, `stat` y lectura de bytes.
 */
import { constants } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { Diagnostics } from "../diagnostics.ts";
import type { Limits } from "../limits.ts";

/** Carpetas que no se recorren: dependencias, artefactos de build, cachés y metadatos de git. */
export const IGNORED_DIRS: ReadonlySet<string> = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  ".pnpm-store",
  ".yarn",
  "bower_components",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".tox",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  ".parcel-cache",
  "coverage",
  ".terraform",
  ".gradle",
  ".idea",
]);

/** Archivo indexado. Las rutas son relativas a la raíz y usan `/`. */
export interface RepoFile {
  /** Ruta relativa (ej. `apps/web/package.json`). */
  path: string;
  /** Nombre del archivo (ej. `package.json`). */
  name: string;
  /** Carpeta que lo contiene, relativa (`""` = raíz). */
  dir: string;
}

export type ReadFailure = "not-indexed" | "not-file" | "too-large" | "budget" | "error";

export type ReadResult = { ok: true; text: string } | { ok: false; reason: ReadFailure };

export interface ReadOptions {
  /** Tope de bytes para esta lectura; nunca sube el de los límites (`maxFileBytes`). */
  maxBytes?: number | undefined;
}

/** La raíz indicada no existe, no es una carpeta o no se puede leer. */
export class RepoAccessError extends Error {
  override name = "RepoAccessError";
}

export interface OpenRepoOptions {
  limits: Limits;
  signal: AbortSignal;
  diagnostics: Diagnostics;
}

// O_NOFOLLOW no existe en Windows; allí la protección es la comprobación de la carpeta real.
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

export class RepoReader {
  /** Ruta real (sin symlinks) de la raíz. */
  readonly root: string;
  /** `true` si el índice se cortó por un límite o por tiempo. */
  readonly truncated: boolean;

  readonly #files: readonly RepoFile[];
  readonly #dirs: readonly string[];
  readonly #byPath: ReadonlyMap<string, RepoFile>;
  readonly #byDir: ReadonlyMap<string, readonly RepoFile[]>;
  readonly #limits: Limits;
  readonly #signal: AbortSignal;
  readonly #diagnostics: Diagnostics;
  #bytesRead = 0;

  private constructor(
    root: string,
    index: { files: RepoFile[]; dirs: string[]; truncated: boolean },
    options: OpenRepoOptions,
  ) {
    this.root = root;
    this.truncated = index.truncated;
    this.#files = index.files;
    this.#dirs = index.dirs;
    this.#byPath = new Map(index.files.map((f) => [f.path, f]));
    const byDir = new Map<string, RepoFile[]>();
    for (const file of index.files) {
      const list = byDir.get(file.dir);
      if (list) list.push(file);
      else byDir.set(file.dir, [file]);
    }
    this.#byDir = byDir;
    this.#limits = options.limits;
    this.#signal = options.signal;
    this.#diagnostics = options.diagnostics;
  }

  /** Resuelve la raíz e indexa el repo respetando los límites. */
  static async open(rootPath: string, options: OpenRepoOptions): Promise<RepoReader> {
    let root: string;
    try {
      // La raíz la elige quien ejecuta el análisis: aquí sí se resuelve si es un symlink.
      root = await realpath(rootPath);
      if (!(await stat(root)).isDirectory()) {
        throw new RepoAccessError(`${rootPath} no es una carpeta`);
      }
    } catch (error) {
      if (error instanceof RepoAccessError) throw error;
      throw new RepoAccessError(`no se pudo abrir ${rootPath}: ${errorCode(error)}`);
    }
    const index = await walk(root, options);
    return new RepoReader(root, index, options);
  }

  /** Todos los archivos indexados, ordenados por ruta. */
  files(): readonly RepoFile[] {
    return this.#files;
  }

  /** Todas las carpetas recorridas (relativas, `""` = raíz), ordenadas. */
  directories(): readonly string[] {
    return this.#dirs;
  }

  has(relPath: string): boolean {
    return this.#byPath.has(relPath);
  }

  /** Archivos directamente dentro de `dir` (sin recursión). */
  listDir(dir: string): readonly RepoFile[] {
    return this.#byDir.get(dir) ?? [];
  }

  /** Archivos con ese nombre en cualquier carpeta (ej. todos los `package.json`). */
  filesNamed(name: string): RepoFile[] {
    return this.#files.filter((f) => f.name === name);
  }

  /**
   * Lee un archivo indexado como texto UTF-8 (sin BOM). Nunca lanza por problemas del archivo:
   * devuelve `ok: false` y deja una advertencia. Sí lanza si el análisis se canceló (tiempo).
   * `maxBytes` baja el tope por archivo para esta lectura (ej. el código de las lentes, ADR-028).
   */
  async readText(relPath: string, options: ReadOptions = {}): Promise<ReadResult> {
    this.#signal.throwIfAborted();
    if (!this.#byPath.has(relPath)) return { ok: false, reason: "not-indexed" };

    const abs = path.join(this.root, ...relPath.split("/"));
    try {
      // Una carpeta intermedia podría haberse cambiado por un symlink después de indexar.
      const realDir = await realpath(path.dirname(abs));
      if (realDir !== this.root && !realDir.startsWith(this.root + path.sep)) {
        this.#diagnostics.warn("symlink-skipped", "ruta fuera de la raíz; no se lee", relPath);
        return { ok: false, reason: "error" };
      }
      const handle = await open(abs, OPEN_FLAGS);
      try {
        const info = await handle.stat();
        if (!info.isFile()) {
          this.#diagnostics.warn("special-file-skipped", "no es un archivo regular", relPath);
          return { ok: false, reason: "not-file" };
        }
        const max = Math.min(this.#limits.maxFileBytes, options.maxBytes ?? Infinity);
        if (info.size > max) {
          this.#diagnostics.warn("file-too-large", `${info.size} bytes (máximo ${max})`, relPath);
          return { ok: false, reason: "too-large" };
        }
        if (this.#bytesRead + info.size > this.#limits.maxTotalBytes) {
          const total = this.#limits.maxTotalBytes;
          this.#diagnostics.warn("read-budget-exceeded", `máximo ${total} bytes leídos`, relPath);
          return { ok: false, reason: "budget" };
        }
        // Se lee como mucho max + 1 bytes: si el archivo creció tras el stat, se detecta y se salta.
        const buffer = Buffer.alloc(Math.min(info.size, max) + 1);
        let length = 0;
        while (length < buffer.length) {
          // oxlint-disable-next-line no-await-in-loop -- lectura por bloques del mismo descriptor
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
          if (bytesRead === 0) break;
          length += bytesRead;
        }
        if (length > max) {
          this.#diagnostics.warn("file-too-large", `creció durante la lectura`, relPath);
          return { ok: false, reason: "too-large" };
        }
        this.#bytesRead += length;
        return { ok: true, text: new TextDecoder("utf-8").decode(buffer.subarray(0, length)) };
      } finally {
        await handle.close();
      }
    } catch (error) {
      this.#diagnostics.warn("read-failed", `no se pudo leer (${errorCode(error)})`, relPath);
      return { ok: false, reason: "error" };
    }
  }
}

/** Recorrido en anchura, determinista (entradas ordenadas por nombre). */
async function walk(
  root: string,
  { limits, signal, diagnostics }: OpenRepoOptions,
): Promise<{ files: RepoFile[]; dirs: string[]; truncated: boolean }> {
  const files: RepoFile[] = [];
  const dirs: string[] = [];
  const queue: { rel: string; depth: number }[] = [{ rel: "", depth: 0 }];
  let truncated = false;

  for (let i = 0; i < queue.length; i++) {
    if (signal.aborted) {
      truncated = true;
      break;
    }
    const { rel, depth } = queue[i]!;
    dirs.push(rel);
    let entries;
    try {
      // oxlint-disable-next-line no-await-in-loop -- recorrido en anchura, en orden fijo
      entries = await readdir(rel === "" ? root : path.join(root, ...rel.split("/")), {
        withFileTypes: true,
      });
    } catch (error) {
      diagnostics.warn("dir-unreadable", `no se pudo listar (${errorCode(error)})`, rel || ".");
      continue;
    }
    entries = entries.toSorted((a, b) => compare(a.name, b.name));

    for (const entry of entries) {
      const relPath = rel === "" ? entry.name : `${rel}/${entry.name}`;
      // `Dirent` describe la entrada sin seguirla: un symlink aparece como symlink.
      if (entry.isSymbolicLink()) {
        diagnostics.warn("symlink-skipped", "los symlinks no se siguen", relPath);
      } else if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        if (depth + 1 > limits.maxDepth) {
          diagnostics.warn(
            "max-depth",
            `más de ${limits.maxDepth} niveles; no se recorre`,
            relPath,
          );
          truncated = true;
          continue;
        }
        queue.push({ rel: relPath, depth: depth + 1 });
      } else if (entry.isFile()) {
        if (files.length >= limits.maxFiles) {
          diagnostics.warn("max-files", `se alcanzó el máximo de ${limits.maxFiles} archivos`);
          return { files: sortByPath(files), dirs: dirs.toSorted(compare), truncated: true };
        }
        files.push({ path: relPath, name: entry.name, dir: rel });
      } else {
        diagnostics.warn("special-file-skipped", "no es un archivo regular", relPath);
      }
    }
  }
  return { files: sortByPath(files), dirs: dirs.toSorted(compare), truncated };
}

/** Comparación por código de unidad, independiente del idioma del sistema (determinismo). */
export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortByPath(files: RepoFile[]): RepoFile[] {
  return files.toSorted((a, b) => compare(a.path, b.path));
}

function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return error instanceof Error ? error.message : String(error);
}
