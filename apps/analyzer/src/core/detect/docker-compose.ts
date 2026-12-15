/**
 * Detector `docker-compose` (tarea 3.4, ADR-016).
 *
 * - Lee `compose.y(a)ml`, `docker-compose.y(a)ml` y sus variantes (`docker-compose.override.yml`,
 *   `compose.prod.yaml`…) fuera de carpetas de pruebas, ejemplos, docs u ocultas. Las variantes
 *   de pruebas (`docker-compose.test.yml`, `compose.e2e.yaml`…) se ignoran (nota 2026-12-11).
 * - Servicio con `build` local → la app de esa carpeta (`app:<carpeta>`): se fusiona con el
 *   contenedor de `package.json` (o de Python, 3.5) en lugar de duplicarlo. Si `dockerfile` está
 *   en una subcarpeta del contexto con un manifiesto, la app es esa subcarpeta.
 * - Servicio con `image` → `svc:<carpeta>/<servicio>`, con tecnologías del catálogo; `db`,
 *   `storage` y `queue` son `database`, el resto `backend`.
 * - Puertos publicados en la descripción (F2). `depends_on` y `links` → aristas: `sql` hacia
 *   bases relacionales, `queue` hacia brokers y `depends` si no se conoce el protocolo (F1).
 * - Prioridad 5: en un nodo compartido, nombre y tipo de `package-json` (10) mandan.
 * - Publica el nombre de cada servicio como alias de host de su nodo (ADR-028). Un nombre que en
 *   dos carpetas apunta a nodos distintos es ambiguo y no se publica.
 */
import path from "node:path";
import type { Edge, EdgeKind, NodeKind, Tech } from "@infra-map/graph-schema";
import { makeId } from "../ids.ts";
import { normalizeImage, parseCompose, type ComposeService } from "../manifest/compose.ts";
import { safeVersion } from "../manifest/package-json.ts";
import { isRequirementsFile } from "../manifest/python.ts";
import { compare, type RepoFile, type RepoReader } from "../repo/reader.ts";
import type { TechCatalog, TechMatch } from "../tech/catalog.ts";
import { loadStackAnalyserCatalog } from "../tech/stack-analyser.ts";
import { isLikelyApp } from "../workspace/workspace.ts";
import type { Detector, HostAlias, NodeDraft } from "./types.ts";

export const DOCKER_COMPOSE_DETECTOR_ID = "docker-compose";

/** Nombres de archivo compose: base y variantes. */
const COMPOSE_FILE = /^(?:docker-)?compose(?:\.([A-Za-z0-9_-]{1,50}))?\.ya?ml$/;

/** Palabras del nombre de una variante que indican un entorno de pruebas, no la topología real. */
const TEST_VARIANT_WORDS: ReadonlySet<string> = new Set(["ci", "e2e", "test", "testing", "tests"]);

/**
 * `true` si el archivo es un compose que se lee: base o variante que no es de pruebas
 * (`docker-compose.test.yml`, `compose.ci.yaml` y `compose.e2e-local.yml` no cuentan).
 */
export function isComposeFile(name: string): boolean {
  const match = COMPOSE_FILE.exec(name);
  if (!match) return false;
  const variant = match[1];
  return (
    variant === undefined ||
    !variant
      .toLowerCase()
      .split(/[-_]+/)
      .some((word) => TEST_VARIANT_WORDS.has(word))
  );
}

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
      const files = repo.files().filter((f) => isComposeFile(f.name) && isLikelyApp(f.dir));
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
      const aliases = new Map<string, string | null>();
      for (const [dir, composeFiles] of byDir) {
        const merged = mergeServices(composeFiles.map((c) => c.services));
        const firstFile = composeFiles[0]?.file.path ?? dir;
        const ids = new Map<string, string>();
        for (const [name, service] of merged) {
          const node = serviceNode(dir, name, service, firstFile, source, catalog, {
            directories,
            repo,
          });
          ids.set(name, node.draft.id);
          addAlias(aliases, name, node.draft.id);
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
        hostAliases: hostAliases(aliases),
      };
    },
  };
}

export const dockerComposeDetector: Detector = createDockerComposeDetector();

/** Nombre de servicio válido como host (RFC 1123, una etiqueta). Docker los resuelve así. */
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Registra el alias; `null` si ese nombre ya apuntaba a otro nodo (ambiguo). */
function addAlias(aliases: Map<string, string | null>, name: string, nodeId: string): void {
  const host = name.toLowerCase();
  if (!HOST_LABEL.test(host)) return;
  const current = aliases.get(host);
  aliases.set(host, current === undefined || current === nodeId ? nodeId : null);
}

function hostAliases(aliases: ReadonlyMap<string, string | null>): HostAlias[] {
  const list: HostAlias[] = [];
  for (const [host, nodeId] of aliases) if (nodeId !== null) list.push({ host, nodeId });
  return list.toSorted((a, b) => compare(a.host, b.host));
}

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
      if (service.buildContext !== undefined) {
        current.buildContext = service.buildContext;
        // Un `build` nuevo sin `dockerfile` vuelve al `Dockerfile` del contexto.
        if (service.dockerfile === undefined) delete current.dockerfile;
        else current.dockerfile = service.dockerfile;
      }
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
  tree: RepoTree,
): ServiceNode {
  const image = service.image === undefined ? undefined : normalizeImage(service.image);
  const matches = image ? catalog.fromDependencies("docker", [image.full, image.short]) : [];
  const version = safeVersion(image?.tag);
  const tech: Tech[] = matches.map((m) =>
    version === undefined ? { name: m.name } : { name: m.name, version },
  );
  const ports = new Set(service.ports);

  const context = resolveAppDir(dir, service, tree);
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

/** Lo que hace falta del índice para ubicar la carpeta de un `build`. */
interface RepoTree {
  directories: ReadonlySet<string>;
  repo: RepoReader;
}

/**
 * Carpeta de la app de un `build`. Es el contexto, salvo que `dockerfile` esté en una subcarpeta
 * suya: entonces, la carpeta más cercana al `dockerfile` (subiendo hasta el contexto) que tenga un
 * manifiesto (`package.json`, `pyproject.toml` o `requirements*.txt`). Ej.: `context: .` con
 * `dockerfile: backend/Dockerfile` es la app `backend`; `dockerfile: docker/api.Dockerfile`, sin
 * manifiesto en `docker/`, sigue siendo la raíz. Solo se consulta el índice: nada se lee.
 */
function resolveAppDir(
  dir: string,
  service: ComposeService,
  { directories, repo }: RepoTree,
): string | undefined {
  const context = resolveContext(dir, service.buildContext, directories);
  if (context === undefined || service.dockerfile === undefined) return context;
  const dockerfileDir = path.posix.dirname(service.dockerfile);
  if (dockerfileDir === ".") return context;
  const target = resolveContext(context, dockerfileDir, directories);
  if (target === undefined || target === context) return context;
  // Solo subcarpetas del contexto: un `dockerfile` fuera de él no dice de qué app es.
  const prefix = context === "" ? "" : `${context}/`;
  if (!target.startsWith(prefix)) return context;
  const parts = target.slice(prefix.length).split("/");
  for (let i = parts.length; i > 0; i--) {
    const candidate = prefix + parts.slice(0, i).join("/");
    if (isLikelyApp(candidate) && hasManifest(repo, candidate)) return candidate;
  }
  return context;
}

/** `true` si la carpeta tiene un manifiesto de app que leen los detectores. */
function hasManifest(repo: RepoReader, dir: string): boolean {
  return repo
    .listDir(dir)
    .some(
      (f) => f.name === "package.json" || f.name === "pyproject.toml" || isRequirementsFile(f.name),
    );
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
