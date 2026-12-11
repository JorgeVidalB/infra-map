/**
 * Constantes del contrato `graph.json` sin TypeBox (ADR-022): versión, enumeraciones y niveles.
 * Se exportan también como `@infra-map/graph-schema/constants` para que el hilo principal de la web
 * las use sin cargar TypeBox; la validación corre en el Web Worker.
 */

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

export type NodeKind = (typeof NODE_KINDS)[number];
export type EdgeKind = (typeof EDGE_KINDS)[number];
export type Lens = (typeof LENSES)[number];
export type Severity = (typeof SEVERITIES)[number];
