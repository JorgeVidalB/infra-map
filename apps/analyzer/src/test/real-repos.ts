/**
 * Fixtures de repos reales (tarea 3.7, ADR-018).
 *
 * Cada repo de `real-repos/sources.json` se guarda como un único JSON (`<nombre>.files.json`)
 * con los archivos que leen los detectores, reducidos al mínimo. El test los vuelve a crear en una
 * carpeta temporal y compara el grafo con `<nombre>.graph.json`. No se guardan como archivos
 * sueltos para que GitHub y Dependabot no los traten como dependencias de este repo.
 *
 * El script `scripts/real-repos.ts` regenera los JSON desde el commit fijado y comprueba que el
 * grafo del repo reducido es idéntico al del repo completo.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { detectDjangoSettings } from "../core/manifest/django.ts";

export const REAL_REPOS_DIR = path.join(import.meta.dirname, "real-repos");

export interface RealRepoSource {
  /** Nombre corto: es el nombre del proyecto en el grafo y el de los archivos de la fixture. */
  name: string;
  /** `propietario/repo` en GitHub. */
  repo: string;
  /** Commit fijado (SHA completo). */
  commit: string;
  /** SHA-256 del tarball de ese commit (codeload de GitHub). */
  sha256: string;
  /** Licencia SPDX del repo. */
  license: string;
  /** Por qué está en la lista. */
  why: string;
}

export interface RealRepoBundle {
  source: { repo: string; commit: string; url: string; license: string };
  /** Texto de la licencia del repo original (las licencias exigen conservar el aviso). */
  licenseText: string;
  /** Ruta relativa → contenido. */
  files: Record<string, string>;
}

export async function readSources(): Promise<RealRepoSource[]> {
  const text = await readFile(path.join(REAL_REPOS_DIR, "sources.json"), "utf8");
  return JSON.parse(text) as RealRepoSource[];
}

export async function readBundle(name: string): Promise<RealRepoBundle> {
  const text = await readFile(path.join(REAL_REPOS_DIR, `${name}.files.json`), "utf8");
  return JSON.parse(text) as RealRepoBundle;
}

/** Qué se hace con un archivo del repo original al crear la fixture. */
export type FixtureKind = "copy" | "settings" | "empty";

const COPY_NAMES: ReadonlySet<string> = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  "pyproject.toml",
]);
const COMPOSE_FILE = /^(?:docker-)?compose(?:\.[A-Za-z0-9_-]{1,50})?\.ya?ml$/;
const REQUIREMENTS_FILE = /^requirements(?:[-_.][A-Za-z0-9_.-]{1,50})?\.txt$/;
const LOCK_FILES: ReadonlySet<string> = new Set(["poetry.lock", "uv.lock"]);

/**
 * `copy`: manifiesto que se copia tal cual. `settings`: `settings.py` que se reduce a las líneas
 * que mira la heurística (`reduceSettings`). `empty`: solo importa que exista (lockfiles).
 * `undefined`: no lo lee ningún detector.
 */
export function fixtureKind(relPath: string): FixtureKind | undefined {
  const name = path.posix.basename(relPath);
  const dir = path.posix.basename(path.posix.dirname(relPath));
  if (COPY_NAMES.has(name) || COMPOSE_FILE.test(name) || REQUIREMENTS_FILE.test(name)) {
    return "copy";
  }
  if (dir === "requirements" && name.endsWith(".txt")) return "copy";
  if (name === "settings.py" || (dir === "settings" && name.endsWith(".py"))) return "settings";
  if (LOCK_FILES.has(name)) return "empty";
  return undefined;
}

/**
 * Deja solo las líneas en las que `detectDjangoSettings` encuentra algo (motor de BD o caché).
 * Así no se copian `SECRET_KEY` ni otros valores.
 */
export function reduceSettings(text: string): string {
  const lines = text.split("\n").filter((line) => detectDjangoSettings(line).length > 0);
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}
