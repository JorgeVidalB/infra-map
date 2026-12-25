/**
 * Detector genérico de manifiestos de app (tarea 6A.3b, ADR-044, M1). Cada lenguaje aporta solo
 * una `ManifestSpec` (archivo, lector, ecosistema y tecnología del lenguaje); el resto es común:
 *
 * - Un contenedor `app:<carpeta>` por cada manifiesto que describe una app, en carpetas que pasan
 *   `isLikelyApp`. Se fusiona con el `build` de docker-compose o con otro detector de la carpeta.
 * - Tecnologías por el catálogo del ecosistema y su tabla propia; la del lenguaje lleva su
 *   versión. La de una dependencia, solo si es exacta y la dependencia es la propia tecnología.
 * - El nombre es el del proyecto, si es un nombre visible seguro (su último segmento, para
 *   `vendor/paquete`); si no, la carpeta.
 * - Las dependencias se entregan a las lentes (huellas, datos, seguridad) con su ecosistema.
 *
 * La lectura es en serie y respeta el presupuesto de `RepoReader` y la señal de cancelación.
 */
import type { Tech } from "@infra-map/graph-schema";
import { makeId } from "../ids.ts";
import type { AppManifest } from "../manifest/app-manifest.ts";
import { compare, type RepoFile } from "../repo/reader.ts";
import { isSafeName } from "@infra-map/override/secrets";
import type { DependencyEcosystem, TechCatalog, TechInfo, TechMatch } from "../tech/catalog.ts";
import { inferContainerKind, versionDescribesTech } from "../tech/kind.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp } from "../workspace/workspace.ts";
import type { Detector, NodeDependencies, NodeDraft } from "./types.ts";

/** Un tipo de manifiesto: por nombre exacto o por extensión, con su lector. */
export interface ManifestFile {
  /** Nombre exacto (`composer.json`) o extensión con punto, en minúsculas (`.csproj`). */
  match: string;
  /** Lector del manifiesto: `undefined` si no se pudo leer. Nunca lanza. */
  parse: (text: string) => AppManifest | undefined;
}

/** Lo que distingue a cada lenguaje. */
export interface ManifestSpec {
  /** Id del detector (`php`, `ruby`, `rust`). */
  id: string;
  /**
   * Manifiestos por prioridad (ADR-045, C2): en cada carpeta se lee solo el primero que exista
   * (`pom.xml` antes que `build.gradle`); entre varios de la misma extensión, el primero por orden.
   */
  files: readonly ManifestFile[];
  /** Ecosistema de sus dependencias en el catálogo. */
  ecosystem: DependencyEcosystem;
  /** Clave del lenguaje en el catálogo (`php`). */
  languageKey: string;
}

/** Prioridad de los detectores de manifiestos: como Go y Python. */
export const MANIFEST_DETECTOR_PRIORITY = 8;

/** Nombre visible de una app: letras, números y `._-`. */
const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** Crea el detector de un lenguaje. El catálogo es inyectable para tests. */
export function createManifestDetector(
  spec: ManifestSpec,
  loadCatalog: () => Promise<TechCatalog> = loadStackAnalyserCatalog,
): Detector {
  return {
    id: spec.id,
    priority: MANIFEST_DETECTOR_PRIORITY,
    async detect({ repo, source, signal }) {
      const files = manifestsByDir(spec, repo.files());
      if (files.length === 0) return {};

      const apps: { dir: string; manifest: AppManifest }[] = [];
      for (const { file, kind } of files) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        const manifest = kind.parse(read.text);
        if (manifest?.isApp) apps.push({ dir: file.dir, manifest });
      }
      if (apps.length === 0) return {};

      const catalog = await loadCatalog();
      const nodes: NodeDraft[] = [];
      const dependencies: NodeDependencies[] = [];
      for (const { dir, manifest } of apps) {
        const node = appNode(spec, dir, manifest, catalog, source);
        nodes.push(node);
        dependencies.push({
          nodeId: node.id,
          ecosystem: spec.ecosystem,
          names: [...manifest.dependencies.keys()].toSorted(compare),
        });
      }
      return { nodes, dependencies };
    },
  };
}

/**
 * El manifiesto de mayor prioridad de cada carpeta que pasa `isLikelyApp`, ordenados por ruta.
 * Los nombres exactos distinguen mayúsculas; las extensiones, no (`Api.CSPROJ`).
 */
export function manifestsByDir(
  spec: ManifestSpec,
  files: readonly RepoFile[],
): { file: RepoFile; kind: ManifestFile }[] {
  const best = new Map<string, { file: RepoFile; kind: ManifestFile; rank: number }>();
  for (const file of files) {
    const rank = rankOf(spec, file.name);
    if (rank < 0 || !isLikelyApp(file.dir)) continue;
    const current = best.get(file.dir);
    const better =
      current === undefined ||
      rank < current.rank ||
      (rank === current.rank && compare(file.path, current.file.path) < 0);
    if (better)
      best.set(file.dir, {
        file,
        kind: spec.files[rank] as ManifestFile,
        rank,
      });
  }
  return [...best.values()]
    .toSorted((a, b) => compare(a.file.path, b.file.path))
    .map(({ file, kind }) => ({ file, kind }));
}

/** `true` si el nombre de archivo es uno de los manifiestos de `spec`. */
export function isManifestName(spec: ManifestSpec, name: string): boolean {
  return rankOf(spec, name) !== -1;
}

/** Posición del primer tipo de manifiesto que encaja con el nombre, o `-1`. */
function rankOf(spec: ManifestSpec, name: string): number {
  const lower = name.toLowerCase();
  return spec.files.findIndex((f) =>
    f.match.startsWith(".")
      ? lower.endsWith(f.match) && lower.length > f.match.length
      : name === f.match,
  );
}

/** Nombre visible del proyecto: el último segmento (`acme/shop` → `shop`), si es seguro. */
export function displayName(name: string | undefined): string | undefined {
  const last = name?.split("/").at(-1);
  return last !== undefined && APP_NAME.test(last) && isSafeName(last) ? last : undefined;
}

/**
 * Versión de la dependencia que activó la tecnología, solo si la dependencia es la propia
 * tecnología (su último segmento, tras `/` o `:`, se llama como ella). La de un driver o un SDK no es la de su
 * servicio.
 */
function versionOf(manifest: AppManifest, match: TechMatch): string | undefined {
  const last = match.dependency.split(/[/:]/).at(-1)?.toLowerCase();
  const sameName = last === match.key || last === match.name.toLowerCase();
  return sameName && versionDescribesTech(match)
    ? manifest.dependencies.get(match.dependency)
    : undefined;
}

function appNode(
  spec: ManifestSpec,
  dir: string,
  manifest: AppManifest,
  catalog: TechCatalog,
  source: string,
): NodeDraft {
  const root = dir === "";
  const matches = catalog.fromDependencies(spec.ecosystem, manifest.dependencies.keys());
  const byKey = new Map<string, Tech>();
  const add = (info: TechInfo | undefined, version?: string) => {
    if (!info || byKey.has(info.key)) return;
    byKey.set(info.key, version === undefined ? { name: info.name } : { name: info.name, version });
  };
  add(catalog.byKey(spec.languageKey), manifest.languageVersion);
  for (const match of matches) add(match, versionOf(manifest, match));
  return {
    id: makeId("app", root ? "." : dir),
    kind: inferContainerKind(matches),
    name: displayName(manifest.name) ?? (root ? source : dir),
    tech: [...byKey.values()],
    location: { repo: source, path: root ? "./" : `${dir}/` },
  };
}
