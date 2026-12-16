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
import { codeLanguage } from "../core/code/files.ts";
import { isComposeFile } from "../core/detect/docker-compose.ts";
import { OVERRIDE_FILE } from "../core/detect/infra-map-yaml.ts";
import { detectDjangoSettings } from "../core/manifest/django.ts";
import { deploymentFile } from "../core/lens/deployment/files.ts";
import { isConfigFile } from "../core/lens/security/files.ts";
import { isRequirementsFile } from "../core/manifest/python.ts";
import sourcesJson from "./real-repos/sources.json" with { type: "json" };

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

/** Nombre corto: se usa en rutas (`.tools/real/<nombre>`), así que nada de `/`, `.` ni `..`. */
const SOURCE_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** `propietario/repo` de GitHub. Se usa en la URL de descarga. */
const GITHUB_REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Identificador SPDX simple (`MIT`, `Apache-2.0`, `BSD-3-Clause`). */
const SPDX = /^[A-Za-z0-9.+-]{1,50}$/;

/**
 * Valida `sources.json` campo por campo. Sus valores acaban en una URL de descarga y en rutas
 * que el script borra con `rm -r`: un nombre como `../x` o un repo con `..` no deben llegar ahí.
 * Lanza si alguna entrada no cumple el formato.
 */
export function parseSources(value: unknown): RealRepoSource[] {
  if (!Array.isArray(value)) throw new TypeError("sources.json debe ser una lista");
  const names = new Set<string>();
  return value.map((entry: unknown, i): RealRepoSource => {
    const field = (key: string): string => {
      const v =
        entry !== null && typeof entry === "object" && Object.hasOwn(entry, key)
          ? (entry as Record<string, unknown>)[key]
          : undefined;
      if (typeof v !== "string") throw new TypeError(`sources.json[${i}].${key} no es un texto`);
      return v;
    };
    const source = {
      name: field("name"),
      repo: field("repo"),
      commit: field("commit"),
      sha256: field("sha256"),
      license: field("license"),
      why: field("why"),
    };
    const repoName = source.repo.split("/")[1];
    const valid =
      SOURCE_NAME.test(source.name) &&
      GITHUB_REPO.test(source.repo) &&
      repoName !== "." &&
      repoName !== ".." &&
      COMMIT.test(source.commit) &&
      SHA256.test(source.sha256) &&
      SPDX.test(source.license) &&
      !names.has(source.name);
    if (!valid) throw new TypeError(`sources.json[${i}] no cumple el formato`);
    names.add(source.name);
    return source;
  });
}

/** Los repos de `sources.json`, ya validados. */
export const SOURCES: readonly RealRepoSource[] = parseSources(sourcesJson);

export async function readBundle(name: string): Promise<RealRepoBundle> {
  const text = await readFile(path.join(REAL_REPOS_DIR, `${name}.files.json`), "utf8");
  return JSON.parse(text) as RealRepoBundle;
}

/** Qué se hace con un archivo del repo original al crear la fixture. */
export type FixtureKind = "copy" | "settings" | "empty" | "code" | "config" | "presence";

const COPY_NAMES: ReadonlySet<string> = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  "pyproject.toml",
]);
const LOCK_FILES: ReadonlySet<string> = new Set(["poetry.lock", "uv.lock"]);

/**
 * `copy`: manifiesto que se copia tal cual. `settings`: `settings.py` que se reduce a las líneas
 * que mira la heurística (`reduceSettings`). `empty`: solo importa que exista (lockfiles).
 * `code`: código que leen las lentes (ADR-028); se guarda completo, porque el AST necesita el
 * archivo entero, y solo si una lente encontró algo en él. `config`: configuración en la que la
 * lente de seguridad busca secretos (ADR-029); solo si encontró algo, y reducida a las líneas de
 * sus hallazgos (`keepLines`). `presence`: archivo de la lente de despliegue que solo cuenta por
 * su ruta (ADR-031); se guarda siempre, reducido como `config`. Los Dockerfiles, workflows y `.tf`
 * se leen enteros (YAML, etapas), así que son `copy`. `undefined`: no lo lee nadie.
 */
export function fixtureKind(relPath: string): FixtureKind | undefined {
  const name = path.posix.basename(relPath);
  const dir = path.posix.basename(path.posix.dirname(relPath));
  // Los mismos predicados que los detectores: un compose de pruebas no se lee ni se guarda.
  // El override del usuario solo se lee en la raíz (ADR-019, H1).
  if (relPath === OVERRIDE_FILE) return "copy";
  if (COPY_NAMES.has(name) || isComposeFile(name) || isRequirementsFile(name)) {
    return "copy";
  }
  if (dir === "requirements" && name.endsWith(".txt")) return "copy";
  if (name === "settings.py" || (dir === "settings" && name.endsWith(".py"))) return "settings";
  if (LOCK_FILES.has(name)) return "empty";
  if (codeLanguage(relPath) !== undefined) return "code";
  const folder = path.posix.dirname(relPath);
  const file = { path: relPath, name, dir: folder === "." ? "" : folder };
  const deployment = deploymentFile(file)?.kind;
  if (deployment === "dockerfile" || deployment === "workflow" || deployment === "terraform") {
    return "copy";
  }
  if (deployment !== undefined) return "presence";
  if (isConfigFile(file)) return "config";
  return undefined;
}

/**
 * Deja las líneas indicadas (contadas desde 1) y vacía las demás: los números de línea no cambian
 * y la búsqueda de secretos, que va línea a línea, da los mismos hallazgos.
 */
export function keepLines(text: string, lines: ReadonlySet<number>): string {
  return text
    .split("\n")
    .map((line, i) => (lines.has(i + 1) ? line : ""))
    .join("\n");
}

/** Vacía las líneas indicadas (contadas desde 1): así un secreto nunca llega a la fixture. */
export function dropLines(text: string, lines: ReadonlySet<number>): string {
  if (lines.size === 0) return text;
  return text
    .split("\n")
    .map((line, i) => (lines.has(i + 1) ? "" : line))
    .join("\n");
}

/**
 * Deja solo las líneas en las que `detectDjangoSettings` encuentra algo (motor de BD o caché).
 * Así no se copian `SECRET_KEY` ni otros valores. Si las lentes encontraron algo en el archivo,
 * también deja esas líneas y vacía el resto, para no mover los números de línea.
 */
export function reduceSettings(
  text: string,
  findingLines: ReadonlySet<number> = new Set(),
): string {
  if (findingLines.size > 0) {
    // Con hallazgos de las lentes, las líneas no pueden moverse: se vacían en lugar de quitarse.
    const keep = new Set(findingLines);
    text.split("\n").forEach((line, i) => {
      if (detectDjangoSettings(line).length > 0) keep.add(i + 1);
    });
    return keepLines(text, keep);
  }
  const lines = text.split("\n").filter((line) => detectDjangoSettings(line).length > 0);
  return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}
