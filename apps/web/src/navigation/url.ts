/**
 * Estado del visor en la URL (tarea 4.3, ADR-023, N4): `?ejemplo=<id>&vista=<id>`, con la History
 * API del navegador (sin router hasta la fase 6).
 *
 * La URL es entrada no confiable (ADR-009): cualquiera puede mandar un enlace con parámetros
 * hostiles.
 * - `ejemplo` solo vale si es el id de uno de `EXAMPLES`. Un archivo del usuario nunca va en la URL.
 * - `vista` tiene que tener la forma de un id del contrato (`isViewId`); si no, se usa `root`. Que
 *   la vista exista lo comprueba el worker al pedirla.
 * - Ningún valor se usa para construir rutas ni peticiones: el ejemplo se busca en la lista y la
 *   vista en el índice del grafo.
 * - Cualquier otro parámetro se descarta: la URL se reescribe en su forma canónica.
 */
import { EXAMPLES } from "../graph/examples.ts";
import { isViewId } from "../graph/view-id.ts";
import { ROOT_VIEW } from "../graph/views.ts";

export const EXAMPLE_PARAM = "ejemplo";
export const VIEW_PARAM = "vista";

export interface UrlTarget {
  /** Id de un ejemplo de la lista, o `undefined` si la URL no abre ninguno. */
  example: string | undefined;
  /** Vista pedida; `root` si no hay o no tiene forma de id. */
  view: string;
}

/** Lee la parte `?…` de la URL. Nunca lanza. */
export function readUrl(search: string): UrlTarget {
  const params = new URLSearchParams(search);
  const exampleParam = params.get(EXAMPLE_PARAM);
  const example = EXAMPLES.find((candidate) => candidate.id === exampleParam)?.id;
  const viewParam = params.get(VIEW_PARAM);
  // Sin ejemplo no hay grafo al que aplicar la vista.
  const view = example !== undefined && isViewId(viewParam) ? viewParam : ROOT_VIEW;
  return { example, view };
}

/**
 * Parte `?…` canónica para un estado: el ejemplo y la vista (omitida si es `root`). Con un archivo
 * (sin ejemplo) la URL queda limpia: al recargar no hay grafo que abrir.
 */
export function searchFor(example: string | undefined, view: string): string {
  if (example === undefined) return "";
  const params = new URLSearchParams({ [EXAMPLE_PARAM]: example });
  if (view !== ROOT_VIEW) params.set(VIEW_PARAM, view);
  return `?${params.toString()}`;
}

/**
 * Lo que se guarda en `history.state` de cada entrada: qué grafo cargado (`graph`, una clave de esta
 * página) y qué vista. Así "atrás" sabe si la entrada es del grafo abierto, incluso con un archivo,
 * que no está en la URL.
 */
export interface HistoryEntry {
  graph: string;
  view: string;
}

const STATE_KEY = "infraMap";

export function historyState(entry: HistoryEntry): Record<string, HistoryEntry> {
  return { [STATE_KEY]: { graph: entry.graph, view: entry.view } };
}

/** Lee `history.state` (puede venir de otra carga de la página o de otro código): se valida. */
export function readHistoryState(state: unknown): HistoryEntry | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const entry: unknown = (state as Record<string, unknown>)[STATE_KEY];
  if (typeof entry !== "object" || entry === null) return undefined;
  const { graph, view } = entry as Record<string, unknown>;
  return typeof graph === "string" && isViewId(view) ? { graph, view } : undefined;
}
