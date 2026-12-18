/**
 * Lentes en el visor (tarea 5.4, ADR-030). Lógica pura, sin hallazgos: la usan el worker (para
 * resumir cada nodo) y el hilo principal (para atenuar nodos y resaltar aristas), que solo importa
 * constantes del contrato (ADR-022).
 *
 * - **Resumen por lente** (W1): por cada nodo de una vista, la peor severidad de los hallazgos de
 *   cada lente, propios o de sus descendientes, y cuántos son alertas (`warn` o `error`).
 * - **Sin datos** (W2): un nodo sin hallazgos de la lente que no toca ninguna arista resaltada.
 * - **Aristas resaltadas** (W2): las de los tipos de `LENS_EDGE_KINDS`.
 * - **URL** (W3): `?lente=` con un nombre en español de `LENS_SLUGS`; cualquier otro valor es
 *   "Todo".
 */
import { LENSES, type EdgeKind, type Lens, type Severity } from "@infra-map/graph-schema/constants";

/** Lente elegida en el visor: una del contrato o todas ("Todo"). */
export type LensFilter = Lens | "all";

export const ALL_LENSES = "all";

/** Resumen de una lente en un nodo, contando sus descendientes. */
export interface LensStat {
  /** Peor severidad de los hallazgos de la lente. */
  worst: Severity;
  /** Hallazgos `warn` o `error` de la lente. */
  alerts: number;
}

/** Solo las lentes con algún hallazgo en el nodo o sus descendientes. */
export type LensStats = Partial<Record<Lens, LensStat>>;

/**
 * Tipos de arista que resalta cada lente. `http` también va en seguridad: es tráfico sin TLS.
 * Datos y despliegue no tienen aún analizador (tarea 5.5), pero sus aristas ya existen en el
 * contrato.
 */
export const LENS_EDGE_KINDS: Readonly<Record<Lens, ReadonlySet<EdgeKind>>> = {
  security: new Set(["oauth", "http"]),
  communication: new Set(["http", "https", "websocket", "grpc", "queue", "webhook"]),
  data: new Set(["sql", "fk", "queue"]),
  deployment: new Set(["deploy"]),
};

/** Valor de `?lente=` para cada lente. */
export const LENS_SLUGS: Readonly<Record<Lens, string>> = {
  security: "seguridad",
  communication: "comunicacion",
  data: "datos",
  deployment: "despliegue",
};

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  info: 0,
  ok: 1,
  warn: 2,
  error: 3,
};

/** `warn` y `error` cuentan como alerta; `ok` e `info` no (ADR-041). */
export function isAlert(severity: Severity): boolean {
  return severity === "warn" || severity === "error";
}

export function worseSeverity(a: Severity | undefined, b: Severity): Severity {
  return a === undefined || SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

export function isLens(value: unknown): value is Lens {
  return typeof value === "string" && (LENSES as readonly string[]).includes(value);
}

/** Lente de un valor de `?lente=` (no confiable), o `undefined` si no es uno de `LENS_SLUGS`. */
export function lensFromSlug(value: string | null): Lens | undefined {
  return LENSES.find((lens) => LENS_SLUGS[lens] === value);
}

/** Si la lente resalta una arista de ese tipo. Con "Todo", ninguna. */
export function isHotEdge(lens: LensFilter, kind: EdgeKind): boolean {
  return lens !== ALL_LENSES && LENS_EDGE_KINDS[lens].has(kind);
}

/** Total de una lente en una vista: alertas de sus nodos (sin los ref) y la peor de ellas. */
export interface LensTotal {
  alerts: number;
  worst?: Severity | undefined;
}

/**
 * Totales por lente de los nodos de una vista. Los nodos de una vista son hermanos, así que sumar
 * sus resúmenes no cuenta dos veces ningún hallazgo. Los ref son de otra rama: no cuentan.
 */
export function viewLensTotals(
  nodes: readonly { ref: boolean; lenses?: LensStats | undefined }[],
): Record<Lens, LensTotal> {
  const totals = Object.fromEntries(LENSES.map((lens) => [lens, { alerts: 0 }])) as Record<
    Lens,
    LensTotal
  >;
  for (const node of nodes) {
    if (node.ref) continue;
    for (const lens of LENSES) {
      const stat = node.lenses?.[lens];
      if (!stat || stat.alerts === 0) continue;
      const total = totals[lens];
      total.alerts += stat.alerts;
      // Con alertas, la peor severidad es `warn` o `error`.
      total.worst = worseSeverity(total.worst, stat.worst);
    }
  }
  return totals;
}
