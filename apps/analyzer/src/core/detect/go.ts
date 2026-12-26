/**
 * Detector `go` (tarea 6A.2, ADR-039).
 *
 * - G1: un contenedor `app:<carpeta>` por cada `go.mod` en una carpeta que puede ser una app
 *   (`isLikelyApp`). Se fusiona con el `build` de docker-compose o con otro detector de la misma
 *   carpeta. Prioridad 8, como Python. Con `go.work`, cada módulo es su propia app; la raíz solo
 *   lo es si tiene su propio `go.mod`.
 * - G2: tecnologías por el catálogo (`golang`) y `go-extra.ts`. Las dependencias `// indirect`
 *   no cuentan. La versión solo se da si el módulo es la propia tecnología (`gin` → Gin 1.10.0).
 * - El nombre es el último segmento de la ruta del módulo (sin la versión mayor), si es seguro;
 *   si no, la carpeta.
 */
import type { Tech } from "@infra-map/graph-schema";
import { makeId } from "../ids.ts";
import { parseGoMod, type GoModule } from "../manifest/go-mod.ts";
import { compare } from "../repo/reader.ts";
import { isSafeName } from "@infra-map/override/secrets";
import { goModuleBase, type TechCatalog, type TechInfo, type TechMatch } from "../tech/catalog.ts";
import { inferContainerKind, versionDescribesTech } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp } from "../workspace/workspace.ts";
import type { Detector, NodeDependencies, NodeDraft } from "./types.ts";

export const GO_DETECTOR_ID = "go";

/** Nombre visible de una app: letras, números y `._-`. */
const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Crea el detector. El catálogo es inyectable para tests. */
export function createGoDetector(
  loadCatalog: () => Promise<TechCatalog> = loadStackAnalyserCatalog,
): Detector {
  return {
    id: GO_DETECTOR_ID,
    priority: 8,
    async detect({ repo, source, signal }) {
      const manifests = repo
        .filesNamed("go.mod")
        .filter((file) => isLikelyApp(file.dir))
        .toSorted((a, b) => compare(a.path, b.path));
      if (manifests.length === 0) return {};

      const modules: { dir: string; module: GoModule }[] = [];
      for (const file of manifests) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        modules.push({ dir: file.dir, module: parseGoMod(read.text) });
      }
      if (modules.length === 0) return {};

      const catalog = await loadCatalog();
      const nodes: NodeDraft[] = [];
      const dependencies: NodeDependencies[] = [];
      for (const { dir, module } of modules) {
        const node = appNode(dir, module, catalog, source);
        nodes.push(node);
        dependencies.push({
          nodeId: node.id,
          ecosystem: "golang",
          names: [...module.requires.keys()].toSorted(compare),
        });
      }
      return { nodes, dependencies };
    },
  };
}

export const goDetector: Detector = createGoDetector();

/** Último segmento de la ruta del módulo, sin la versión mayor (`example.com/api/v2` → `api`). */
function moduleName(module: string | undefined): string | undefined {
  if (module === undefined) return undefined;
  const name = goModuleBase(module).split("/").at(-1);
  return name !== undefined && APP_NAME.test(name) && isSafeName(name) ? name : undefined;
}

/**
 * Versión del módulo que activó la tecnología, solo si el módulo es la propia tecnología (su
 * último segmento se llama como ella). La de un driver o un SDK no es la de su servicio.
 */
function versionOf(module: GoModule, match: TechMatch): string | undefined {
  const last = goModuleBase(match.dependency).split("/").at(-1)?.toLowerCase();
  const sameName = last === match.key || last === match.name.toLowerCase();
  return sameName && versionDescribesTech(match)
    ? module.requires.get(match.dependency)
    : undefined;
}

function appNode(dir: string, module: GoModule, catalog: TechCatalog, source: string): NodeDraft {
  const root = dir === "";
  const matches = catalog.fromDependencies("golang", module.requires.keys());
  const byKey = new Map<string, Tech>();
  const add = (info: TechInfo | undefined, version?: string) => {
    if (!info || byKey.has(info.key)) return;
    byKey.set(info.key, version === undefined ? { name: info.name } : { name: info.name, version });
  };
  add(catalog.byKey("golang"), module.go);
  for (const match of matches) add(match, versionOf(module, match));
  return {
    id: makeId("app", root ? "." : dir),
    kind: inferContainerKind(matches),
    name: moduleName(module.module) ?? (root ? source : dir),
    tech: [...byKey.values()],
    location: { repo: source, path: root ? "./" : `${dir}/` },
  };
}
