/**
 * Detector `package-json` (tarea 3.2, ADR-013, ADR-014).
 *
 * - Un contenedor por cada `package.json` indexado (`app:<carpeta>`), colgado del sistema. La
 *   jerarquía del monorepo y qué paquetes son apps llegan en la tarea 3.3.
 * - D1: si la raíz es un workspace (`workspaces` o `pnpm-workspace.yaml`), sus tecnologías van
 *   al nodo sistema en lugar de crear un contenedor hecho solo de herramientas.
 * - D2: el tipo se infiere de las tecnologías de ejecución (`inferContainerKind`).
 * - D3: las `devDependencies` aportan tecnologías, pero no deciden el tipo.
 * - D4: solo se copian versiones con forma de rango simple (`safeVersion`).
 */
import type { Tech } from "@infra-map/graph-schema";
import { makeId, ROOT_ID } from "../ids.ts";
import {
  parsePackageJson,
  parsePackageManager,
  safeVersion,
  type PackageJson,
} from "../manifest/package-json.ts";
import type { RepoFile } from "../repo/reader.ts";
import { isNpmName, type TechCatalog, type TechMatch } from "../tech/catalog.ts";
import { inferContainerKind } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import type { Detector, NodeDraft } from "./types.ts";

export const PACKAGE_JSON_DETECTOR_ID = "package-json";

/** Crea el detector. El catálogo es inyectable para tests. */
export function createPackageJsonDetector(
  loadCatalog: () => Promise<TechCatalog> = loadStackAnalyserCatalog,
): Detector {
  return {
    id: PACKAGE_JSON_DETECTOR_ID,
    priority: 10,
    async detect({ repo, source, signal }) {
      const files = repo.filesNamed("package.json");
      if (files.length === 0) return {};
      const catalog = await loadCatalog();
      const pnpmWorkspace = repo.has("pnpm-workspace.yaml");

      const nodes: NodeDraft[] = [];
      for (const file of files) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        const manifest = parsePackageJson(read.text);
        if (!manifest) continue;
        const isWorkspaceRoot = file.dir === "" && (manifest.hasWorkspaces || pnpmWorkspace);
        nodes.push(toNode(file, manifest, catalog, source, isWorkspaceRoot));
      }
      return { nodes };
    },
  };
}

export const packageJsonDetector: Detector = createPackageJsonDetector();

function toNode(
  file: RepoFile,
  manifest: PackageJson,
  catalog: TechCatalog,
  source: string,
  isWorkspaceRoot: boolean,
): NodeDraft {
  const runtime = catalog.fromDependencies("npm", manifest.runtime.keys());
  const dev = catalog.fromDependencies("npm", manifest.dev.keys());
  const tech = collectTech(manifest, catalog, runtime, dev);

  // D1: en la raíz de un workspace el ensamblador fusiona con el sistema (nombre y tipo propios).
  if (isWorkspaceRoot) return { id: ROOT_ID, kind: "system", name: source, tech };

  const root = file.dir === "";
  // El nombre solo se usa si es un nombre npm válido: nunca texto libre del repo.
  const name =
    manifest.name !== undefined && isNpmName(manifest.name)
      ? manifest.name
      : root
        ? source
        : file.dir;
  return {
    id: makeId("app", root ? "." : file.dir),
    kind: inferContainerKind(runtime),
    name,
    tech,
    location: { repo: source, path: root ? "./" : `${file.dir}/` },
  };
}

/** Node.js, el gestor de paquetes y las tecnologías del catálogo (las de ejecución ganan). */
function collectTech(
  manifest: PackageJson,
  catalog: TechCatalog,
  runtime: readonly TechMatch[],
  dev: readonly TechMatch[],
): Tech[] {
  const byKey = new Map<string, Tech>();
  const add = (key: string, name: string, version: string | undefined) => {
    if (byKey.has(key)) return;
    byKey.set(key, version === undefined ? { name } : { name, version });
  };

  const node = catalog.byKey("nodejs");
  if (node) add(node.key, node.name, undefined);
  const manager = parsePackageManager(manifest.packageManager);
  const managerInfo = manager && catalog.byKey(manager.key);
  if (manager && managerInfo) add(managerInfo.key, managerInfo.name, manager.version);

  for (const match of runtime) {
    add(match.key, match.name, safeVersion(manifest.runtime.get(match.dependency)));
  }
  for (const match of dev) {
    add(match.key, match.name, safeVersion(manifest.dev.get(match.dependency)));
  }
  return [...byKey.values()];
}
