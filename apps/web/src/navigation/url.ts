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
 * - `nodo` (tarea 4.4, ADR-024, D5): el nodo seleccionado, con la forma de un id de nodo
 *   (`isNodeId`). Que esté en la vista lo comprueba `App`; si no, se descarta.
 * - `lente` (tarea 5.4, ADR-030, W3): uno de los nombres de `LENS_SLUGS`; cualquier otro valor es
 *   "Todo". Al cambiarla se reescribe la entrada actual: no añade entradas al historial ni va en
 *   `history.state`.
 * - `pantalla` (tarea 6B.1, ADR-047, F7): `mapa` o `informe`. Sin él, un enlace a una vista, un nodo
 *   o una lente abre el mapa, y los demás el informe. Solo se escribe `mapa`, y solo si hace falta:
 *   con el informe abierto, la URL no lleva la vista, el nodo ni la lente.
 *   `tareas` (ADR-064) solo vale en un proyecto de la API.
 *   `cambios` (ADR-066), lo mismo.
 *   Un proyecto de la API abre el resumen en vez del informe (ADR-069): ahí el que se escribe es `informe`.
 * - `version` (ADR-066): el id de un mapa anterior de un proyecto de la API, un UUID.
 * - `desde` y `hasta` (ADR-066): los dos mapas que se comparan en `cambios`, dos UUID distintos.
 * - Cualquier otro parámetro se descarta: la URL se reescribe en su forma canónica.
 */
import type { Lens } from "@infra-map/graph-schema/constants";
import { isUuid } from "../api/ids.ts";
import { EXAMPLES } from "../graph/examples.ts";
import { LENS_SLUGS, lensFromSlug } from "../graph/lenses.ts";
import { isNodeId, isViewId } from "../graph/view-id.ts";
import { ROOT_VIEW } from "../graph/views.ts";

export const EXAMPLE_PARAM = "ejemplo";
export const VIEW_PARAM = "vista";
export const NODE_PARAM = "nodo";
export const LENS_PARAM = "lente";
export const SCREEN_PARAM = "pantalla";
export const VERSION_PARAM = "version";
export const FROM_PARAM = "desde";
export const TO_PARAM = "hasta";

/**
 * Pestaña del visor: el informe en lenguaje simple, el mapa o, en un proyecto de la API, el resumen, las tareas y los
 * cambios.
 */
export type Screen = "summary" | "report" | "map" | "tasks" | "changes";

export interface UrlTarget {
  /** Id de un ejemplo de la lista, o `undefined` si la URL no abre ninguno. */
  example: string | undefined;
  /** Vista pedida; `root` si no hay o no tiene forma de id. */
  view: string;
  /** Nodo seleccionado, si tiene forma de id de nodo. */
  node: string | undefined;
  /** Lente elegida; `undefined` es "Todo". */
  lens: Lens | undefined;
  screen: Screen;
}

/** Lee la parte `?…` de la URL. Nunca lanza. */
export function readUrl(search: string): UrlTarget {
  const params = new URLSearchParams(search);
  const exampleParam = params.get(EXAMPLE_PARAM);
  const example = EXAMPLES.find((candidate) => candidate.id === exampleParam)?.id;
  // Sin ejemplo no hay grafo al que aplicar la vista.
  if (example === undefined) {
    return { example, view: ROOT_VIEW, node: undefined, lens: undefined, screen: "report" };
  }
  const target = readViewParams(search);
  // Un ejemplo no tiene resumen, tareas ni historial.
  return { example, ...target, screen: target.screen === "map" ? "map" : "report" };
}

/**
 * Vista, nodo y lente de la URL cuando la ruta ya identifica el grafo (un proyecto de la API,
 * ADR-034, D5). Las mismas reglas que con un ejemplo. Nunca lanza.
 */
export function readViewParams(search: string): Omit<UrlTarget, "example"> {
  const params = new URLSearchParams(search);
  const viewParam = params.get(VIEW_PARAM);
  const nodeParam = params.get(NODE_PARAM);
  const view = isViewId(viewParam) ? viewParam : ROOT_VIEW;
  const node = isNodeId(nodeParam) ? nodeParam : undefined;
  const lens = lensFromSlug(params.get(LENS_PARAM));
  const onMap = view !== ROOT_VIEW || node !== undefined || lens !== undefined;
  return { view, node, lens, screen: readScreen(params.get(SCREEN_PARAM), onMap) };
}

function readScreen(value: string | null, onMap: boolean): Screen {
  if (value === "mapa") return "map";
  if (value === "informe") return "report";
  if (value === "tareas") return "tasks";
  if (value === "cambios") return "changes";
  return onMap ? "map" : "summary";
}

/** Los dos mapas que se comparan. */
export interface ComparePair {
  from: string;
  to: string;
}

/** Los mapas que pide comparar la URL, si pide dos. */
export function readCompare(search: string): ComparePair | undefined {
  const params = new URLSearchParams(search);
  const from = params.get(FROM_PARAM);
  const to = params.get(TO_PARAM);
  return isUuid(from) && isUuid(to) && from !== to ? { from, to } : undefined;
}

/** Lo que se ve en el visor, para escribirlo en la URL. */
export interface ViewTarget extends Omit<UrlTarget, "example"> {
  /** Solo en `changes`. */
  compare?: ComparePair | undefined;
}

/**
 * Parte `?…` canónica para un estado: el ejemplo, la vista (omitida si es `root`), el nodo
 * seleccionado y la lente (omitida si es "Todo"). Con un archivo (sin ejemplo) la URL queda limpia:
 * al recargar no hay grafo que abrir.
 */
export function searchFor(example: string | undefined, target: ViewTarget): string {
  if (example === undefined) return "";
  return paramsFor(new URLSearchParams({ [EXAMPLE_PARAM]: example }), target);
}

/**
 * Como `searchFor`, para un grafo que identifica la ruta: sin `ejemplo` (ADR-034, D5). Con `version`, un mapa anterior
 * del proyecto.
 */
export function routeSearchFor(target: ViewTarget, version?: string): string {
  const params = new URLSearchParams(version === undefined ? {} : { [VERSION_PARAM]: version });
  if (target.screen === "report") params.set(SCREEN_PARAM, "informe");
  return paramsFor(params, target);
}

/** El mapa anterior que pide la URL, si pide uno. */
export function readVersion(search: string): string | undefined {
  const value = new URLSearchParams(search).get(VERSION_PARAM);
  return isUuid(value) ? value : undefined;
}

function paramsFor(params: URLSearchParams, target: ViewTarget): string {
  const { view, node, lens, screen, compare } = target;
  if (screen === "map") {
    if (view !== ROOT_VIEW) params.set(VIEW_PARAM, view);
    if (node !== undefined) params.set(NODE_PARAM, node);
    if (lens !== undefined) params.set(LENS_PARAM, LENS_SLUGS[lens]);
    if (view === ROOT_VIEW && node === undefined && lens === undefined) {
      params.set(SCREEN_PARAM, "mapa");
    }
  }
  if (screen === "tasks") params.set(SCREEN_PARAM, "tareas");
  if (screen === "changes") {
    params.set(SCREEN_PARAM, "cambios");
    if (compare !== undefined) {
      params.set(FROM_PARAM, compare.from);
      params.set(TO_PARAM, compare.to);
    }
  }
  const search = params.toString();
  return search === "" ? "" : `?${search}`;
}

/**
 * Lo que se guarda en `history.state` de cada entrada: qué grafo cargado (`graph`, una clave de esta
 * página), qué vista, qué nodo seleccionado y qué pestaña. Así "atrás" sabe si la entrada es del grafo abierto, incluso con un archivo,
 * que no está en la URL.
 */
export interface HistoryEntry {
  graph: string;
  view: string;
  node?: string | undefined;
  screen: Screen;
}

const SCREENS: readonly Screen[] = ["summary", "report", "map", "tasks", "changes"];
const STATE_KEY = "infraMap";

export function historyState(entry: HistoryEntry): Record<string, HistoryEntry> {
  const { graph, view, node, screen } = entry;
  return { [STATE_KEY]: { graph, view, screen, ...(node === undefined ? {} : { node }) } };
}

/** Lee `history.state` (puede venir de otra carga de la página o de otro código): se valida. */
export function readHistoryState(state: unknown): HistoryEntry | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const entry: unknown = (state as Record<string, unknown>)[STATE_KEY];
  if (typeof entry !== "object" || entry === null) return undefined;
  const { graph, view, node, screen: tab } = entry as Record<string, unknown>;
  if (typeof graph !== "string" || !isViewId(view)) return undefined;
  const screen = SCREENS.find((id) => id === tab) ?? "map";
  return isNodeId(node) ? { graph, view, node, screen } : { graph, view, screen };
}
