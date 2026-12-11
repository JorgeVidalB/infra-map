/**
 * Esquema del contrato `graph.json` (ADR-007, ADR-011).
 * Cada `Type.*` es a la vez JSON Schema (en tiempo de ejecución) y un tipo TS (con `Static`).
 * Documentación de cada campo: docs/contrato-graph.md.
 */
import { Type, type Static } from "typebox";

/** Versión semver del esquema. Cambios incompatibles suben la versión mayor. */
export const SCHEMA_VERSION = "0.2.0";

// ---------------------------------------------------------------------------
// Enumeraciones
// ---------------------------------------------------------------------------

/** Tipos de nodo. Determinan ícono y color en la web. */
export const NODE_KINDS = [
  "actor",
  "system",
  "frontend",
  "backend",
  "database",
  "cloud",
  "external",
  "module",
  "file",
  "endpoint",
  "table",
] as const;

/** Tipos de relación entre nodos. */
export const EDGE_KINDS = [
  "https",
  "grpc",
  "websocket",
  "oauth",
  "sql",
  "queue",
  "webhook",
  "import",
  "fk",
  "deploy",
  // 0.2.0: dependencia sin protocolo conocido (ej. `depends_on` de docker-compose, ADR-016).
  "depends",
] as const;

/** Lentes (vistas transversales). Los nombres visibles los traduce la web. */
export const LENSES = ["security", "communication", "data", "deployment"] as const;

/** Severidad de un hallazgo. `ok` = hallazgo positivo o informativo. */
export const SEVERITIES = ["ok", "warn", "error"] as const;

/** Niveles del modelo C4: 1 sistema, 2 contenedores, 3 componentes, 4 detalle. */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 4;

// ---------------------------------------------------------------------------
// Primitivos con límites (ADR-009: entrada no confiable, tamaños acotados)
// ---------------------------------------------------------------------------

/** Caracteres válidos de un id (lo usan también los productores para validar antes de emitir). */
export const ID_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._:/@-]*$";
export const ID_MAX_LENGTH = 200;

/** Identificador estable dentro del grafo (ej. `web`, `nova-api:src/orders`). */
export const Id = Type.String({ minLength: 1, maxLength: ID_MAX_LENGTH, pattern: ID_PATTERN });

const ShortText = Type.String({ minLength: 1, maxLength: 200 });
const LongText = Type.String({ minLength: 1, maxLength: 2000 });
const RepoPath = Type.String({ minLength: 1, maxLength: 1000 });
const Sha = Type.String({ pattern: "^[0-9a-f]{7,64}$" });
const DateTime = Type.String({ format: "date-time" });
const HttpUrl = Type.String({ maxLength: 2000, pattern: "^https?://" });
const Percent = Type.Number({ minimum: 0, maximum: 100 });

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

/** Repositorio analizado. `name` es la clave que usan las ubicaciones. */
export const Source = Type.Object(
  {
    name: ShortText,
    url: Type.Optional(HttpUrl),
    ref: Type.Optional(ShortText),
    commit: Type.Optional(Sha),
  },
  { additionalProperties: false },
);

/** Metadatos del análisis que produjo el grafo. */
export const Analysis = Type.Object(
  {
    generatedAt: DateTime,
    generator: Type.Object(
      { name: ShortText, version: ShortText },
      { additionalProperties: false },
    ),
    sources: Type.Array(Source, { minItems: 1, maxItems: 100 }),
  },
  { additionalProperties: false },
);

export const Project = Type.Object(
  {
    id: Id,
    name: ShortText,
    description: Type.Optional(LongText),
  },
  { additionalProperties: false },
);

/** Ubicación dentro de un repositorio de `analysis.sources`. */
export const Location = Type.Object(
  {
    repo: ShortText,
    path: RepoPath,
    line: Type.Optional(Type.Integer({ minimum: 1 })),
  },
  { additionalProperties: false },
);

/** Tecnología detectada (ej. React 18). */
export const Tech = Type.Object(
  {
    name: ShortText,
    version: Type.Optional(Type.String({ minLength: 1, maxLength: 50 })),
  },
  { additionalProperties: false },
);

export const Commit = Type.Object(
  {
    sha: Sha,
    message: LongText,
    date: DateTime,
    repo: Type.Optional(ShortText),
  },
  { additionalProperties: false },
);

/** Actividad reciente: cuántos cambios hubo en la ventana y los últimos commits. */
export const Activity = Type.Object(
  {
    windowDays: Type.Integer({ minimum: 1, maximum: 365 }),
    changes: Type.Integer({ minimum: 0 }),
    commits: Type.Optional(Type.Array(Commit, { maxItems: 50 })),
  },
  { additionalProperties: false },
);

export const Node = Type.Object(
  {
    id: Id,
    /** Nodo que lo contiene. Ausente = nivel 1. */
    parentId: Type.Optional(Id),
    level: Type.Integer({ minimum: MIN_LEVEL, maximum: MAX_LEVEL }),
    kind: Type.Enum(NODE_KINDS),
    name: ShortText,
    description: Type.Optional(LongText),
    tech: Type.Optional(Type.Array(Tech, { maxItems: 100 })),
    location: Type.Optional(Location),
    url: Type.Optional(HttpUrl),
    activity: Type.Optional(Activity),
  },
  { additionalProperties: false },
);

export const Edge = Type.Object(
  {
    from: Id,
    to: Id,
    kind: Type.Enum(EDGE_KINDS),
    label: Type.Optional(ShortText),
  },
  { additionalProperties: false },
);

/** Hallazgo de una lente sobre un nodo. Nunca contiene el valor de un secreto (ADR-009). */
export const Finding = Type.Object(
  {
    nodeId: Id,
    lens: Type.Enum(LENSES),
    severity: Type.Enum(SEVERITIES),
    message: LongText,
    ruleId: Type.Optional(ShortText),
    location: Type.Optional(Location),
  },
  { additionalProperties: false },
);

/** Posición en % del lienzo (0–100). */
export const Position = Type.Object({ x: Percent, y: Percent }, { additionalProperties: false });

/**
 * Posiciones opcionales por vista. La clave de la vista es el id del nodo que se está viendo
 * por dentro, o `root` para el nivel 1. Sin posiciones, la web calcula el layout (ELK).
 */
export const Layout = Type.Record(Type.String(), Type.Record(Type.String(), Position));

export const Graph = Type.Object(
  {
    $schema: Type.Optional(Type.String({ maxLength: 500 })),
    schemaVersion: Type.String({ pattern: "^\\d+\\.\\d+\\.\\d+$" }),
    analysis: Analysis,
    project: Project,
    nodes: Type.Array(Node, { maxItems: 100_000 }),
    edges: Type.Array(Edge, { maxItems: 500_000 }),
    findings: Type.Array(Finding, { maxItems: 500_000 }),
    layout: Type.Optional(Layout),
  },
  {
    additionalProperties: false,
    $id: "https://raw.githubusercontent.com/JorgeVidalB/infra-map/main/packages/graph-schema/graph.schema.json",
  },
);

export type NodeKind = (typeof NODE_KINDS)[number];
export type EdgeKind = (typeof EDGE_KINDS)[number];
export type Lens = (typeof LENSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type Source = Static<typeof Source>;
export type Analysis = Static<typeof Analysis>;
export type Project = Static<typeof Project>;
export type Location = Static<typeof Location>;
export type Tech = Static<typeof Tech>;
export type Commit = Static<typeof Commit>;
export type Activity = Static<typeof Activity>;
export type Node = Static<typeof Node>;
export type Edge = Static<typeof Edge>;
export type Finding = Static<typeof Finding>;
export type Position = Static<typeof Position>;
export type Layout = Static<typeof Layout>;
export type Graph = Static<typeof Graph>;
