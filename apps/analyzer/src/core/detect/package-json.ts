/**
 * Detector `package-json` (tareas 3.2 y 3.3, ADR-013, ADR-014, ADR-015).
 *
 * - Un contenedor `app:<carpeta>` por cada paquete que es una app, colgado del sistema:
 *   - en un monorepo (E1–E2), solo los miembros del workspace;
 *   - sin workspace (E3), todos salvo los de carpetas de pruebas, ejemplos, docs u ocultas.
 * - D1: si la raíz es un workspace, sus tecnologías van al nodo sistema.
 * - D2: el tipo se infiere de las tecnologías de ejecución (`inferContainerKind`).
 * - D3: las `devDependencies` aportan tecnologías, pero no deciden el tipo.
 * - D4: solo se copian versiones con forma de rango simple (`safeVersion`).
 * - E4: arista `import` cuando un paquete depende (en ejecución) de otro del repo.
 */
import type { Edge, Tech } from "@infra-map/graph-schema";
import { compare } from "../repo/reader.ts";
import { makeId, ROOT_ID } from "../ids.ts";
import {
  parsePackageJson,
  parsePackageManager,
  safeVersion,
  type PackageJson,
} from "../manifest/package-json.ts";
import { isNpmName, type TechCatalog, type TechMatch } from "../tech/catalog.ts";
import { inferContainerKind } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp, resolveWorkspace } from "../workspace/workspace.ts";
import type { Detector, NodeDraft } from "./types.ts";

export const PACKAGE_JSON_DETECTOR_ID = "package-json";

/** Un `package.json` leído y válido. */
interface Manifest {
  dir: string;
  manifest: PackageJson;
}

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

      // Primera pasada: leer todos los manifiestos (en serie: presupuesto determinista).
      const manifests: Manifest[] = [];
      for (const file of files) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        const manifest = parsePackageJson(read.text);
        if (manifest) manifests.push({ dir: file.dir, manifest });
      }

      // Segunda pasada: qué paquetes son apps, según el workspace o la heurística (E3).
      const rootManifest = manifests.find((m) => m.dir === "")?.manifest;
      const workspace = await resolveWorkspace(
        repo,
        rootManifest,
        manifests.map((m) => m.dir),
      );
      const members = workspace?.members;
      const isApp = (dir: string): boolean =>
        members === undefined ? isLikelyApp(dir) : members.has(dir);

      const nodes: NodeDraft[] = [];
      const containers: (Manifest & { id: string })[] = [];
      for (const entry of manifests) {
        if (entry.dir === "" && workspace !== undefined) {
          nodes.push(systemNode(entry.manifest, catalog, source));
        } else if (entry.dir === "" || isApp(entry.dir)) {
          const node = containerNode(entry, catalog, source);
          nodes.push(node);
          containers.push({ ...entry, id: node.id });
        }
      }
      return { nodes, edges: internalEdges(containers) };
    },
  };
}

export const packageJsonDetector: Detector = createPackageJsonDetector();

/** D1: en la raíz de un workspace el ensamblador fusiona con el sistema (nombre y tipo propios). */
function systemNode(manifest: PackageJson, catalog: TechCatalog, source: string): NodeDraft {
  const runtime = catalog.fromDependencies("npm", manifest.runtime.keys());
  const dev = catalog.fromDependencies("npm", manifest.dev.keys());
  return {
    id: ROOT_ID,
    kind: "system",
    name: source,
    tech: collectTech(manifest, catalog, runtime, dev),
  };
}

function containerNode(
  { dir, manifest }: Manifest,
  catalog: TechCatalog,
  source: string,
): NodeDraft {
  const runtime = catalog.fromDependencies("npm", manifest.runtime.keys());
  const dev = catalog.fromDependencies("npm", manifest.dev.keys());
  const root = dir === "";
  return {
    id: makeId("app", root ? "." : dir),
    kind: inferContainerKind(runtime),
    // El nombre solo se usa si es un nombre npm válido: nunca texto libre del repo.
    name: validName(manifest) ?? (root ? source : dir),
    tech: collectTech(manifest, catalog, runtime, dev),
    location: { repo: source, path: root ? "./" : `${dir}/` },
  };
}

function validName(manifest: PackageJson): string | undefined {
  return manifest.name !== undefined && isNpmName(manifest.name) ? manifest.name : undefined;
}

/**
 * E4: arista `import` de A a B si una dependencia de ejecución de A es el nombre de B. Los
 * nombres repetidos entre paquetes son ambiguos y no generan aristas.
 */
function internalEdges(containers: readonly (Manifest & { id: string })[]): Edge[] {
  const byName = new Map<string, string | null>();
  for (const { manifest, id } of containers) {
    const name = validName(manifest);
    if (name !== undefined) byName.set(name, byName.has(name) ? null : id);
  }
  const edges: Edge[] = [];
  for (const { manifest, id } of containers) {
    for (const dependency of [...manifest.runtime.keys()].toSorted(compare)) {
      const target = byName.get(dependency);
      if (target && target !== id) edges.push({ from: id, to: target, kind: "import" });
    }
  }
  return edges;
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
