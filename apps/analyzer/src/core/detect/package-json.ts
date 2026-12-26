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
 * - Ruido en monorepos (nota 2026-12-11 en ADR-015 y ADR-014):
 *   - los paquetes de configuración (`@acme/eslint-config`, `tsconfig`…) no son contenedores;
 *   - los linters y el lenguaje (ESLint, Prettier, TypeScript) que un miembro solo usa en
 *     desarrollo van al nodo sistema en lugar de repetirse en cada contenedor.
 */
import type { Edge, Tech } from "@infra-map/graph-schema";
import { compare } from "../repo/reader.ts";
import { makeId, ROOT_ID } from "../ids.ts";
import { isSafeName } from "@infra-map/override/secrets";
import { safeVersion } from "@infra-map/override/version";
import {
  parsePackageJson,
  parsePackageManager,
  type PackageJson,
} from "../manifest/package-json.ts";
import { isNpmName, type TechCatalog, type TechMatch } from "../tech/catalog.ts";
import { inferContainerKind, versionDescribesTech } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp, resolveWorkspace } from "../workspace/workspace.ts";
import type { Detector, NodeDependencies, NodeDraft } from "./types.ts";

export const PACKAGE_JSON_DETECTOR_ID = "package-json";

/**
 * Categorías del catálogo que, si un miembro de un workspace solo las usa en desarrollo, se
 * muestran en el sistema: son herramientas del repo, no del contenedor.
 */
const WORKSPACE_TOOL_TYPES: ReadonlySet<string> = new Set(["language", "linter"]);

/** Carpetas donde un monorepo suele guardar sus paquetes de configuración. */
const CONFIG_DIRS: ReadonlySet<string> = new Set(["config", "configs", "tooling"]);

/** Nombre (sin scope) de un paquete de configuración: `eslint-config`, `tsconfig`, `config`. */
const CONFIG_NAME = /(?:^|-)(?:ts)?config$/;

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

      const candidates = manifests.filter((m) => m.dir !== "" && isApp(m.dir));
      const isModule = (m: PackageJson) =>
        inferContainerKind(catalog.fromDependencies("npm", m.runtime.keys())) === "module";
      const config =
        members === undefined ? new Set<string>() : configPackages(candidates, isModule);

      const nodes: NodeDraft[] = [];
      const containers: (Manifest & { id: string })[] = [];
      const workspaceTools: Tech[] = [];
      const dependencies: NodeDependencies[] = [];
      for (const entry of manifests) {
        if (entry.dir === "" && workspace !== undefined) {
          nodes.push(systemNode(entry.manifest, catalog, source));
        } else if (entry.dir === "" || (isApp(entry.dir) && !config.has(entry.dir))) {
          const { node, tools } = containerNode(entry, catalog, source, workspace !== undefined);
          nodes.push(node);
          workspaceTools.push(...tools);
          containers.push({ ...entry, id: node.id });
          dependencies.push({
            nodeId: node.id,
            ecosystem: "npm",
            names: [...entry.manifest.runtime.keys()].toSorted(compare),
          });
        }
      }
      if (workspaceTools.length > 0) {
        // El ensamblador fusiona este nodo con el sistema: solo aporta tecnologías.
        nodes.push({ id: ROOT_ID, kind: "system", name: source, tech: workspaceTools });
      }
      return { nodes, edges: internalEdges(containers), dependencies };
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

/**
 * Contenedor de un paquete. En un workspace, los linters y el lenguaje que el paquete solo usa en
 * desarrollo salen aparte (`tools`, sin versión) para ir al sistema.
 */
function containerNode(
  { dir, manifest }: Manifest,
  catalog: TechCatalog,
  source: string,
  inWorkspace: boolean,
): { node: NodeDraft; tools: Tech[] } {
  const runtime = catalog.fromDependencies("npm", manifest.runtime.keys());
  const allDev = catalog.fromDependencies("npm", manifest.dev.keys());
  const runtimeKeys = new Set(runtime.map((m) => m.key));
  const isTool = (m: TechMatch) =>
    inWorkspace && WORKSPACE_TOOL_TYPES.has(m.type) && !runtimeKeys.has(m.key);
  const dev = allDev.filter((m) => !isTool(m));
  const tools = allDev.filter(isTool).map((m): Tech => ({ name: m.name }));
  const root = dir === "";
  return {
    node: {
      id: makeId("app", root ? "." : dir),
      kind: inferContainerKind(runtime),
      // El nombre solo se usa si es un nombre npm válido: nunca texto libre del repo.
      name: validName(manifest) ?? (root ? source : dir),
      tech: collectTech(manifest, catalog, runtime, dev),
      location: { repo: source, path: root ? "./" : `${dir}/` },
    },
    tools,
  };
}

/**
 * Carpetas de los miembros que son paquetes de configuración y no contenedores. Lo son si ningún
 * otro miembro depende de ellos en ejecución, son `module` (sin interfaz, servidor ni datos) y
 * además:
 * - algún miembro los usa en desarrollo (`@acme/eslint-config` en `devDependencies`), o
 * - siguen la convención: carpeta `tooling/`, `config/` o `configs/`, o nombre `*-config` o
 *   `tsconfig`.
 * Un paquete que otro usa en ejecución nunca se oculta.
 */
function configPackages(
  members: readonly Manifest[],
  isModule: (manifest: PackageJson) => boolean,
): Set<string> {
  const runtimeUsed = new Set<string>();
  const devUsed = new Set<string>();
  for (const { manifest } of members) {
    for (const name of manifest.runtime.keys()) runtimeUsed.add(name);
    for (const name of manifest.dev.keys()) devUsed.add(name);
  }
  const config = new Set<string>();
  for (const { dir, manifest } of members) {
    const name = validName(manifest);
    if (name !== undefined && runtimeUsed.has(name)) continue;
    if (!isModule(manifest)) continue;
    const byUse = name !== undefined && devUsed.has(name);
    const parents = dir.split("/").slice(0, -1);
    const byConvention =
      parents.some((part) => CONFIG_DIRS.has(part)) ||
      (name !== undefined && CONFIG_NAME.test(name.split("/").at(-1) ?? ""));
    if (byUse || byConvention) config.add(dir);
  }
  return config;
}

function validName(manifest: PackageJson): string | undefined {
  const { name } = manifest;
  return name !== undefined && isNpmName(name) && isSafeName(name) ? name : undefined;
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

/**
 * Versión declarada de la dependencia, si es un rango simple y describe a la tecnología: la de un
 * cliente o driver no es la de su servicio (3.8, P2), así que `pg: "^8"` no es Postgres 8.
 */
function versionOf(deps: ReadonlyMap<string, string>, match: TechMatch): string | undefined {
  return versionDescribesTech(match) ? safeVersion(deps.get(match.dependency)) : undefined;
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

  for (const match of runtime) add(match.key, match.name, versionOf(manifest.runtime, match));
  for (const match of dev) add(match.key, match.name, versionOf(manifest.dev, match));
  return [...byKey.values()];
}
