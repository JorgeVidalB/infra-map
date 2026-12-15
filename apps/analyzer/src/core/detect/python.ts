/**
 * Detector `python` (tarea 3.5, ADR-017).
 *
 * - G2: `requirements.txt`, `requirements[-_.]*.txt` y `requirements/*.txt` (estos, de la carpeta
 *   padre). Los nombres con `dev`, `test`, `lint`, `docs`, `local`… son de desarrollo.
 * - G3: `pyproject.toml` (PEP 621, PEP 735, Poetry y `dev-dependencies` de uv). Un `pyproject`
 *   sin proyecto ni dependencias (solo configuración de herramientas) no crea nodo.
 * - G4: `settings.py` y `settings/*.py` de Django, con una búsqueda de literales que nunca copia
 *   valores. Aporta tecnologías a la app Python más cercana por encima.
 * - G5: el catálogo compara nombres normalizados (PEP 503) y se completa con `python-extra.ts`.
 * - G6: un contenedor `app:<carpeta>` por app, que se fusiona con el de `package.json` o con el
 *   `build` de docker-compose. Prioridad 8 (entre docker-compose, 5, y package-json, 10).
 * - La raíz de un workspace de uv sin `[project]` no es una app: sus tecnologías van al sistema,
 *   como la raíz de un workspace npm (D1 de ADR-014; nota 2026-12-11 en ADR-017).
 * - G7: solo carpetas que pasan `isLikelyApp` (ADR-015). Sin aristas entre paquetes Python.
 */
import type { Tech } from "@infra-map/graph-schema";
import { makeId, ROOT_ID } from "../ids.ts";
import { detectDjangoSettings } from "../manifest/django.ts";
import {
  isDevGroup,
  isRequirementsFile,
  parsePyproject,
  parseRequirementsTxt,
  type PythonDependencies,
} from "../manifest/python.ts";
import { compare, type RepoFile } from "../repo/reader.ts";
import {
  normalizePythonName,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "../tech/catalog.ts";
import { inferContainerKind, versionDescribesTech } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp } from "../workspace/workspace.ts";
import type { Detector, NodeDependencies, NodeDraft } from "./types.ts";

export const PYTHON_DETECTOR_ID = "python";

/** Archivo dentro de una carpeta `requirements/` (`base.txt`, `production.txt`…). */
const REQUIREMENTS_DIR_FILE = /^[A-Za-z0-9_.-]{1,60}\.txt$/;
/** Módulo dentro de una carpeta `settings/` de Django (`base.py`, `production.py`…). */
const SETTINGS_DIR_FILE = /^[A-Za-z0-9_]{1,60}\.py$/;

/** Lo que se va reuniendo de una app (una carpeta). */
interface PythonApp {
  dir: string;
  name?: string;
  runtime: Map<string, string | undefined>;
  dev: Map<string, string | undefined>;
  /** `true` si hay un manifiesto que la declara (requirements o un proyecto en pyproject). */
  declared: boolean;
  /** `true` si un `pyproject.toml` declara un proyecto (`[project]` o `[tool.poetry]`). */
  isProject: boolean;
  /** `true` si su `pyproject.toml` es la raíz de un workspace de uv. */
  isUvWorkspace: boolean;
  usesPoetry: boolean;
  /** Claves de tecnología encontradas en `settings.py`. */
  settings: Set<string>;
}

/** Crea el detector. El catálogo es inyectable para tests. */
export function createPythonDetector(
  loadCatalog: () => Promise<TechCatalog> = loadStackAnalyserCatalog,
): Detector {
  return {
    id: PYTHON_DETECTOR_ID,
    priority: 8,
    async detect({ repo, source, signal }) {
      const manifests = repo.files().filter((f) => manifestApp(f) !== undefined);
      if (manifests.length === 0) return {};

      const apps = new Map<string, PythonApp>();
      for (const file of manifests) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        const dir = manifestApp(file) ?? file.dir;
        const app = apps.get(dir) ?? newApp(dir);
        if (file.name === "pyproject.toml") {
          const manifest = parsePyproject(read.text);
          if (!manifest) continue;
          if (app.name === undefined && manifest.name !== undefined) app.name = manifest.name;
          mergeInto(app.runtime, manifest.runtime);
          mergeInto(app.dev, manifest.dev);
          app.declared ||= manifest.isProject || manifest.runtime.size + manifest.dev.size > 0;
          app.isProject ||= manifest.isProject;
          app.isUvWorkspace ||= manifest.isUvWorkspace;
          app.usesPoetry ||= manifest.usesPoetry;
        } else {
          const dependencies = parseRequirementsTxt(read.text);
          const base = file.name.slice(0, -".txt".length);
          mergeInto(isDevGroup(base) ? app.dev : app.runtime, dependencies);
          app.declared = true;
        }
        apps.set(dir, app);
      }
      for (const [dir, app] of apps) if (!app.declared) apps.delete(dir);
      // Raíz de un workspace de uv sin `[project]`: solo herramientas del workspace (D1).
      const root = apps.get("");
      const workspaceRoot = root?.isUvWorkspace === true && !root.isProject ? root : undefined;
      if (workspaceRoot) apps.delete("");
      if (apps.size === 0 && !workspaceRoot) return {};

      // settings.py: solo se leen si tienen una app Python por encima.
      for (const file of repo.files().filter(isSettingsFile)) {
        const app = nearestApp(apps, file.dir);
        if (!app) continue;
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        for (const key of detectDjangoSettings(read.text)) app.settings.add(key);
      }

      const catalog = await loadCatalog();
      const has = (name: string) => repo.has(name);
      const built = [...apps.values()]
        .toSorted((a, b) => compare(a.dir, b.dir))
        .map((app) => ({ app, node: appNode(app, catalog, source, has) }));
      const nodes: NodeDraft[] = built.map(({ node }) => node);
      const dependencies: NodeDependencies[] = built.map(({ app, node }) => ({
        nodeId: node.id,
        ecosystem: "python",
        names: [...app.runtime.keys()].toSorted(compare),
      }));
      if (workspaceRoot) {
        // El ensamblador lo fusiona con el sistema: solo cuentan sus tecnologías.
        const { tech } = appNode(workspaceRoot, catalog, source, has);
        nodes.unshift({ id: ROOT_ID, kind: "system", name: source, ...(tech ? { tech } : {}) });
      }
      return { nodes, dependencies };
    },
  };
}

export const pythonDetector: Detector = createPythonDetector();

/** Carpeta de la app a la que pertenece un manifiesto, o `undefined` si no es un manifiesto. */
function manifestApp(file: RepoFile): string | undefined {
  if (!isLikelyApp(file.dir)) return undefined;
  if (file.name === "pyproject.toml" || isRequirementsFile(file.name)) return file.dir;
  const parts = file.dir.split("/");
  if (parts.at(-1) === "requirements" && REQUIREMENTS_DIR_FILE.test(file.name)) {
    return parts.slice(0, -1).join("/");
  }
  return undefined;
}

/** `settings.py` o un módulo de una carpeta `settings/`, fuera de pruebas, ejemplos y docs. */
function isSettingsFile(file: RepoFile): boolean {
  if (!isLikelyApp(file.dir)) return false;
  if (file.name === "settings.py") return true;
  return file.dir.split("/").at(-1) === "settings" && SETTINGS_DIR_FILE.test(file.name);
}

/** La app de `dir` o la de la carpeta más cercana por encima. */
function nearestApp(apps: ReadonlyMap<string, PythonApp>, dir: string): PythonApp | undefined {
  const parts = dir === "" ? [] : dir.split("/");
  for (let i = parts.length; i >= 0; i--) {
    const app = apps.get(parts.slice(0, i).join("/"));
    if (app) return app;
  }
  return undefined;
}

function newApp(dir: string): PythonApp {
  return {
    dir,
    runtime: new Map(),
    dev: new Map(),
    declared: false,
    isProject: false,
    isUvWorkspace: false,
    usesPoetry: false,
    settings: new Set(),
  };
}

/** Suma dependencias; si ya estaba, se queda la primera versión. */
function mergeInto(target: Map<string, string | undefined>, source: PythonDependencies): void {
  for (const [name, version] of source) if (!target.has(name)) target.set(name, version);
}

/**
 * Versión declarada de la dependencia que activó la tecnología, solo si el paquete es la propia
 * tecnología (`django` → Django). La de un driver no es la de su servicio: `psycopg2==2.9.9` no
 * dice la versión de PostgreSQL.
 */
function versionOf(deps: PythonDependencies, match: TechMatch): string | undefined {
  const sameName =
    normalizePythonName(match.key) === match.dependency ||
    normalizePythonName(match.name) === match.dependency;
  // Aunque se llame igual, un cliente no dice la versión de su servicio (3.8, P3).
  return sameName && versionDescribesTech(match) ? deps.get(match.dependency) : undefined;
}

function appNode(
  app: PythonApp,
  catalog: TechCatalog,
  source: string,
  has: (path: string) => boolean,
): NodeDraft {
  const root = app.dir === "";
  const prefix = root ? "" : `${app.dir}/`;
  const runtime = catalog.fromDependencies("python", app.runtime.keys());
  const dev = catalog.fromDependencies("python", app.dev.keys());
  const settings = [...app.settings]
    .map((key) => catalog.byKey(key))
    .filter((t): t is TechInfo => t !== undefined);

  const byKey = new Map<string, Tech>();
  const add = (info: TechInfo | undefined, version?: string) => {
    if (!info || byKey.has(info.key)) return;
    byKey.set(info.key, version === undefined ? { name: info.name } : { name: info.name, version });
  };
  add(catalog.byKey("python"));
  if (app.usesPoetry || has(`${prefix}poetry.lock`)) add(catalog.byKey("poetry"));
  if (has(`${prefix}uv.lock`)) add(catalog.byKey("uv"));
  for (const match of runtime) add(match, versionOf(app.runtime, match));
  for (const match of settings) add(match);
  for (const match of dev) add(match, versionOf(app.dev, match));

  return {
    id: makeId("app", root ? "." : app.dir),
    // D3 (ADR-014): las dependencias de desarrollo no deciden el tipo; settings.py sí.
    kind: inferContainerKind([...runtime, ...settings]),
    // El nombre solo se usa si es un nombre de PyPI válido: nunca texto libre del repo.
    name: app.name ?? (root ? source : app.dir),
    tech: [...byKey.values()],
    location: { repo: source, path: root ? "./" : prefix },
  };
}
