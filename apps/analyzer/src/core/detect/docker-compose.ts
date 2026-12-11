/**
 * Detector `docker-compose` (tarea 3.4, ADR-016).
 *
 * - Lee `compose.y(a)ml`, `docker-compose.y(a)ml` y sus variantes (`docker-compose.override.yml`,
 *   `compose.prod.yaml`…) fuera de carpetas de pruebas, ejemplos, docs u ocultas.
 * - Servicio con `build` local → la app de esa carpeta (`app:<carpeta>`): se fusiona con el
 *   contenedor de `package.json` (o de Python, 3.5) en lugar de duplicarlo.
 * - Servicio con `image` → `svc:<carpeta>/<servicio>`, con tecnologías del catálogo; `db`,
 *   `storage` y `queue` son `database`, el resto `backend`.
 * - Puertos publicados en la descripción (F2). `depends_on` y `links` → aristas: `sql` hacia
 *   bases relacionales, `queue` hacia brokers y `depends` si no se conoce el protocolo (F1).
 * - Prioridad 5: en un nodo compartido, nombre y tipo de `package-json` (10) mandan.
 */
import path from "node:path";
import type { Edge, EdgeKind, NodeKind, Tech } from "@infra-map/graph-schema";
import { makeId } from "../ids.ts";
import { normalizeImage, parseCompose, type ComposeService } from "../manifest/compose.ts";
import { safeVersion } from "../manifest/package-json.ts";
import { compare, type RepoFile } from "../repo/reader.ts";
import type { TechCatalog, TechMatch } from "../tech/catalog.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp } from "../workspace/workspace.ts";
import type { Detector, NodeDraft } from "./types.ts";

export const DOCKER_COMPOSE_DETECTOR_ID = "docker-compose";

/** Nombres de archivo compose: base y variantes. */
const COMPOSE_FILE = /^(?:docker-)?compose(?:\.([A-Za-z0-9_-]{1,50}))?\.ya?ml$/;

/** Bases de datos relacionales: `depends_on` hacia ellas es una arista `sql`. */
const RELATIONAL: ReadonlySet<string> = new Set([
  "cockroachdb",
  "mariadb",
  "mssql",
  "mysql",
  "percona",
  "postgresql",
  "tidb",
  "timescaledb",
]);

/** Categorías del catálogo que se dibujan como almacén de datos. */
const DATA_TYPES: ReadonlySet<string> = new Set(["db", "storage", "queue"]);

/** Nodo en construcción, con lo necesario para decidir el tipo de las aristas. */
interface ServiceNode {
  draft: NodeDraft;
  ports: Set<string>;
  matches: TechMatch[];
}

/** Crea el detector. El catálogo es inyectable para tests. */
export function createDockerComposeDetector(
  loadCatalog: () => Promise<TechCatalog> = loadStackAnalyserCatalog,
): Detector {
  return {
    id: DOCKER_COMPOSE_DETECTOR_ID,
    priority: 5,
    async detect({ repo, source, signal }) {
      const files = repo.files().filter((f) => COMPOSE_FILE.test(f.name) && isLikelyApp(f.dir));
      if (files.length === 0) return {};
      const catalog = await loadCatalog();
      const directories = new Set(repo.directories());

      // Por carpeta: los servicios de todos sus archivos, primero los base y luego las variantes.
      const byDir = new Map<string, { file: RepoFile; services: Map<string, ComposeService> }[]>();
      for (const file of files.toSorted(baseFirst)) {
        signal.throwIfAborted();
        // oxlint-disable-next-line no-await-in-loop -- lectura en serie (presupuesto determinista)
        const read = await repo.readText(file.path);
        if (!read.ok) continue;
        const services = parseCompose(read.text);
        if (!services) continue;
        const list = byDir.get(file.dir) ?? [];
        list.push({ file, services });
        byDir.set(file.dir, list);
      }

      const nodes = new Map<string, ServiceNode>();
      const edges: Edge[] = [];
      for (const [dir, composeFiles] of byDir) {
        const merged = mergeServices(composeFiles.map((c) => c.services));
        const firstFile = composeFiles[0]?.file.path ?? dir;
        const ids = new Map<string, string>();
        for (const [name, service] of merged) {
          const node = serviceNode(dir, name, service, firstFile, source, catalog, directories);
          ids.set(name, node.draft.id);
          const current = nodes.get(node.draft.id);
          nodes.set(node.draft.id, current ? mergeNode(current, node) : node);
        }
        for (const [name, service] of merged) {
          const from = ids.get(name);
          for (const { service: target, via } of service.dependsOn) {
            const to = ids.get(target);
            if (from === undefined || to === undefined || from === to) continue;
            const kind = edgeKind(nodes.get(to)?.matches ?? []);
            edges.push({ from, to, kind, label: via });
          }
        }
      }

      return {
        nodes: [...nodes.values()].map(({ draft, ports }) => {
          if (ports.size > 0) draft.description = `Puertos: ${[...ports].join(", ")}`;
          return draft;
        }),
        edges: dedupe(edges),
      };
    },
  };
}

export const dockerComposeDetector: Detector = createDockerComposeDetector();

/** Archivos base (`compose.yaml`, `docker-compose.yml`) antes que las variantes. */
function baseFirst(a: RepoFile, b: RepoFile): number {
  return compare(a.dir, b.dir) || isVariant(a) - isVariant(b) || compare(a.name, b.name);
}

/** 1 si es una variante (`docker-compose.override.yml`), 0 si es un archivo base. */
function isVariant(file: RepoFile): number {
  return COMPOSE_FILE.exec(file.name)?.[1] === undefined ? 0 : 1;
}

/** Como Compose: lo posterior sobrescribe `image` y `build`; puertos y dependencias se suman. */
function mergeServices(files: readonly Map<string, ComposeService>[]): Map<string, ComposeService> {
  const merged = new Map<string, ComposeService>();
  for (const services of files) {
    for (const [name, service] of services) {
      const current = merged.get(name);
      if (!current) {
        merged.set(name, {
          ...service,
          ports: [...service.ports],
          dependsOn: [...service.dependsOn],
        });
        continue;
      }
      if (service.image !== undefined) current.image = service.image;
      if (service.buildContext !== undefined) current.buildContext = service.buildContext;
      current.ports.push(...service.ports.filter((p) => !current.ports.includes(p)));
      current.dependsOn.push(...service.dependsOn);
    }
  }
  return merged;
}

function serviceNode(
  dir: string,
  name: string,
  service: ComposeService,
  composePath: string,
  source: string,
  catalog: TechCatalog,
  directories: ReadonlySet<string>,
): ServiceNode {
  const image = service.image === undefined ? undefined : normalizeImage(service.image);
  const matches = image ? catalog.fromDependencies("docker", [image.full, image.short]) : [];
  const version = safeVersion(image?.tag);
  const tech: Tech[] = matches.map((m) =>
    version === undefined ? { name: m.name } : { name: m.name, version },
  );
  const ports = new Set(service.ports);

  const context = resolveContext(dir, service.buildContext, directories);
  if (context !== undefined) {
    const root = context === "";
    return {
      draft: {
        id: makeId("app", root ? "." : context),
        kind: "backend",
        name,
        tech,
        location: { repo: source, path: root ? "./" : `${context}/` },
      },
      ports,
      matches,
    };
  }
  const kind: NodeKind = matches.some((m) => DATA_TYPES.has(m.type)) ? "database" : "backend";
  return {
    draft: {
      id: makeId("svc", dir === "" ? name : `${dir}/${name}`),
      kind,
      name,
      tech,
      location: { repo: source, path: composePath },
    },
    ports,
    matches,
  };
}

/**
 * Carpeta de `build` relativa a la raíz, si es local, queda dentro del repo y está indexada.
 * `""` es la raíz.
 */
function resolveContext(
  dir: string,
  context: string | undefined,
  directories: ReadonlySet<string>,
): string | undefined {
  if (context === undefined || path.posix.isAbsolute(context) || context.includes("\\")) {
    return undefined;
  }
  const joined = path.posix.normalize(path.posix.join(dir === "" ? "." : dir, context));
  const relative = joined === "." ? "" : joined.replace(/\/$/, "");
  if (relative === ".." || relative.startsWith("../")) return undefined;
  return directories.has(relative) ? relative : undefined;
}

function mergeNode(a: ServiceNode, b: ServiceNode): ServiceNode {
  const tech = [...(a.draft.tech ?? []), ...(b.draft.tech ?? [])];
  return {
    draft: { ...a.draft, tech },
    ports: new Set([...a.ports, ...b.ports]),
    matches: [...a.matches, ...b.matches],
  };
}

/** `sql` hacia una base relacional, `queue` hacia un broker y `depends` si no se sabe. */
function edgeKind(target: readonly TechMatch[]): EdgeKind {
  if (target.some((m) => RELATIONAL.has(m.key))) return "sql";
  if (target.some((m) => m.type === "queue")) return "queue";
  return "depends";
}

/** Una arista por par de nodos: gana la primera (`depends_on` antes que `links`). */
function dedupe(edges: readonly Edge[]): Edge[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const key = `${e.from}\u0000${e.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
