/**
 * Repos de prueba creados en carpetas temporales. Lo peligroso (symlinks hacia fuera, archivos
 * enormes, secretos falsos) se genera al correr el test y nunca se versiona.
 */
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export interface TempRepo {
  /** Carpeta del repo. */
  root: string;
  /** Carpeta hermana, fuera del repo (destino de symlinks que intentan escapar). */
  outside: string;
  cleanup(): Promise<void>;
}

/** Crea un repo temporal con los archivos indicados (`ruta relativa → contenido`). */
export async function makeRepo(files: Record<string, string | Buffer> = {}): Promise<TempRepo> {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "infra-map-fixture-")));
  const root = path.join(base, "repo");
  const outside = path.join(base, "fuera");
  await mkdir(root);
  await mkdir(outside);
  await writeFiles(root, files);
  return { root, outside, cleanup: () => rm(base, { recursive: true, force: true }) };
}

export async function writeFiles(dir: string, files: Record<string, string | Buffer>) {
  await Promise.all(
    Object.entries(files).map(async ([rel, content]) => {
      const file = path.join(dir, ...rel.split("/"));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content);
    }),
  );
}

/**
 * Token falso con forma de token de GitHub. Se arma en tiempo de ejecución para que gitleaks no
 * lo marque en el código fuente; no es una credencial real.
 */
export const FAKE_SECRET = ["ghp", "_", "Fak3T0k3nF0rT3st1ngInfraMap0nly00000"].join("");
