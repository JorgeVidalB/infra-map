/**
 * Constantes del contrato `graph.json` sin TypeBox (ADR-022): versión, ids, enumeraciones y niveles.
 * Se exportan también como `@infra-map/graph-schema/constants` para que el hilo principal de la web
 * las use sin cargar TypeBox; la validación corre en el Web Worker.
 */

/** Versión semver del esquema. Cambios incompatibles suben la versión mayor. */
export const SCHEMA_VERSION = "0.7.0";

/**
 * Caracteres válidos de un id (lo usan también los productores para validar antes de emitir, y la
 * web para validar el id de vista que llega en la URL, ADR-023).
 */
export const ID_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._:/@-]*$";
export const ID_MAX_LENGTH = 200;

/**
 * Id de la vista de nivel 1 (la clave de `layout` y la que usa la web). Desde 0.3.0 está reservado:
 * ningún nodo puede llamarse así, porque su vista chocaría con la raíz.
 */
export const ROOT_VIEW_ID = "root";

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
  // 0.4.0: HTTP sin TLS. No se llama `https` a una conexión en texto plano (ADR-028).
  "http",
] as const;

/** Lentes (vistas transversales). Los nombres visibles los traduce la web. */
export const LENSES = ["security", "communication", "data", "deployment"] as const;

/**
 * Severidad de un hallazgo. `info` (0.6.0, ADR-041) = dato sin riesgo, que no cuenta como aviso
 * (ruido: plantillas, tests, valores de relleno); `ok` = hallazgo positivo.
 */
export const SEVERITIES = ["info", "ok", "warn", "error"] as const;

/**
 * Cobertura (0.5.0, ADR-038): cuánto se entendió de cada lenguaje.
 * - `analyzed`: con gramática y reglas (las lentes leen su código).
 * - `manifest-only`: solo se leen sus manifiestos o se cuentan sus archivos.
 * - `unsupported`: no se lee.
 */
export const COVERAGE_STATUSES = ["analyzed", "manifest-only", "unsupported"] as const;

/**
 * Motivo de un hueco de cobertura (0.5.0, ADR-038).
 * - `unsupported-language`: código en un lenguaje sin soporte.
 * - `unsupported-manifest`: manifiesto conocido que no se lee (ej. `pom.xml`).
 * - `no-owner`: código con soporte que no pertenece a ningún contenedor.
 * - `limit`: no se leyó por un límite del análisis.
 * - `skipped`: no se pudo leer o analizar (demasiado grande, minificado, tiempo agotado…).
 */
export const COVERAGE_REASONS = [
  "unsupported-language",
  "unsupported-manifest",
  "no-owner",
  "limit",
  "skipped",
] as const;

/** Máximos de `coverage.languages` y `coverage.gaps`. */
export const MAX_COVERAGE_LANGUAGES = 100;
export const MAX_COVERAGE_GAPS = 500;

/** Máximo de `analysis.rules`. */
export const MAX_ANALYSIS_RULES = 500;

/** Niveles del modelo C4: 1 sistema, 2 contenedores, 3 componentes, 4 detalle. */
export const MIN_LEVEL = 1;
export const MAX_LEVEL = 4;

export type NodeKind = (typeof NODE_KINDS)[number];
export type EdgeKind = (typeof EDGE_KINDS)[number];
export type Lens = (typeof LENSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];
export type CoverageReason = (typeof COVERAGE_REASONS)[number];
