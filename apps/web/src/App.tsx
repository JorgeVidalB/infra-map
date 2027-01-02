/**
 * Visor web (fase 4).
 * - Tarea 4.1 (ADR-021): cargar un graph.json (archivo o ejemplo) y validarlo con el contrato.
 * - Tarea 4.2 (ADR-022): validación, vistas y layout en un Web Worker; lienzo con React Flow.
 * - Tarea 4.3 (ADR-023): zoom por niveles. Se entra en cualquier nodo con hijos (N1); breadcrumb
 *   (N2); Esc sube un nivel (N3); la vista va en la URL con la History API (N4). El estado vive
 *   aquí, en `useState` (N8).
 * - Tarea 4.4 (ADR-024): panel de detalle del nodo seleccionado o, si no hay, del de la vista
 *   (D1); un clic en un nodo sin hijos lo selecciona (D2); el nodo va en la URL (D5).
 * - Tarea 4.5 (ADR-025): barra lateral con el proyecto, sus repos y el stack detectado (B1–B7).
 * - Tarea 5.4 (ADR-030): selector de lentes. La lente va en la URL (`?lente=`) con `replaceState`:
 *   cambiarla no añade entradas al historial, y "atrás" la mantiene (W3).
 * - Tarea 6.4 (ADR-034): con `remote`, abre el último grafo de un proyecto de la API. La ruta
 *   (`/w/…/p/…`) identifica el grafo; la vista, el nodo y la lente van en `?vista=&nodo=&lente=`
 *   como con un ejemplo. El router solo cambia de pantalla: dentro del visor, la History API.
 * - Tarea 6B.1 (ADR-047, F7): pestañas "Informe" y "Mapa". Se abre el informe, salvo que el enlace
 *   lleve a una vista, un nodo o una lente. Cambiar de pestaña añade una entrada al historial.
 */
import type { Lens, ValidationIssue } from "@infra-map/graph-schema";
import type { ApiResult } from "./api/errors.ts";
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { isOpenTask, type Task } from "./api/parse.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import { Frame } from "./components/Frame.tsx";
import { ValidationErrors } from "./components/ValidationErrors.tsx";
import { DetailPanel } from "./components/DetailPanel.tsx";
import { ReportView } from "./components/ReportView.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { PAGE_PADDING, PAGE_WIDTH } from "./components/ui.tsx";
import { MapToolbar, ViewHeader, type Crumb } from "./components/ViewHeader.tsx";
import { Welcome, type OpenActions } from "./components/Welcome.tsx";
import type { OpenRequest } from "./navigation/open-request.ts";
import { EXAMPLES, type GraphExample } from "./graph/examples.ts";
import type { NodeDetail } from "./graph/detail.ts";
import type { LaidOutView, PlacedNode } from "./graph/layout.ts";
import { ALL_LENSES, type LensFilter } from "./graph/lenses.ts";
import type { PieceHints } from "./graph/new-piece.ts";
import { countByNode, type MapNodes } from "./graph/map-nodes.ts";
import type { ReportData, ReportProblem } from "./graph/report.ts";
import { LENS_LABELS } from "./graph/summary.ts";
import { ROOT_VIEW } from "./graph/views.ts";
import { GraphCanvas } from "./graph-view/index.ts";
import {
  historyState,
  readHistoryState,
  readCompare,
  readUrl,
  readVersion,
  readViewParams,
  routeSearchFor,
  searchFor,
  type Screen,
} from "./navigation/url.ts";
import { createWorkerService } from "./worker/client.ts";
import type { GraphInfo, GraphService, LoadSource } from "./worker/protocol.ts";

type ViewState =
  | { status: "idle" }
  | { status: "loading"; source: string }
  | { status: "invalid"; source: string; errors: ValidationIssue[] }
  | {
      status: "ready";
      /** Clave del grafo abierto (una por carga). */
      graph: string;
      info: GraphInfo;
      warnings: ValidationIssue[];
      view?: LaidOutView | undefined;
      /** Se está calculando una vista. */
      pending: boolean;
      /** La última vista pedida no se pudo calcular. */
      failed: boolean;
      /** Nodo seleccionado para el panel de detalle; siempre uno de la vista. */
      selected?: string | undefined;
    };

/**
 * Nodo del panel sin selección (D1): el de la vista o, en la raíz, el sistema si solo hay uno.
 */
function contextNode(view: LaidOutView): string | undefined {
  if (view.id !== ROOT_VIEW) return view.id;
  const systems = view.nodes.filter((node) => !node.ref && node.kind === "system");
  return systems.length === 1 ? systems[0]?.id : undefined;
}

/**
 * Selección al llegar a una vista. Si viene de la URL o del historial (`restore`), el nodo pedido
 * si está en la vista. Si no, al subir, el nodo del que se venía (como el mock); al entrar, ninguno.
 */
function selectionFor(
  previous: LaidOutView | undefined,
  next: LaidOutView,
  restore: { node: string | undefined } | undefined,
): string | undefined {
  const inView = (id: string | undefined) =>
    id !== undefined && next.nodes.some((node) => node.id === id) ? id : undefined;
  if (restore) return inView(restore.node);
  if (!previous || previous.trail.length <= next.trail.length) return undefined;
  const ids = previous.trail.map((crumb) => crumb.id);
  const isAncestor = next.trail.every((crumb, i) => ids[i] === crumb.id);
  return isAncestor ? inView(ids[next.trail.length]) : undefined;
}

/** Qué muestra el panel: la selección o el nodo de la vista (D1), y si se puede entrar en él. */
function panelTarget(view: LaidOutView, selected: string | undefined) {
  const nodeId = selected ?? contextNode(view);
  const placed = view.nodes.find((node) => node.id === nodeId);
  return {
    nodeId,
    isContext: selected === undefined,
    canEnter: placed !== undefined && !placed.ref && canEnter(placed),
  };
}

/** Cómo queda el historial al mostrar una vista: entrada nueva, la misma o sin tocar ("atrás"). */
type HistoryMode = "push" | "replace" | "none";

/**
 * Se entra en cualquier nodo con hijos (N1). Los "ref" nunca: los excluye el lienzo. Fuera del
 * componente: es estable entre renders (el lienzo memoiza con ella).
 */
function canEnter(node: PlacedNode): boolean {
  return node.hasChildren;
}

/**
 * Distingue las entradas del historial de esta carga de la página: `history.state` sobrevive a una
 * recarga, pero el grafo (y el worker) no.
 */
const PAGE_ID = Math.random().toString(36).slice(2);

/** Esc no sube con el foco en un campo de texto ni con un diálogo abierto (N3). */
function ignoresEscape(target: EventTarget | null): boolean {
  if (document.querySelector("dialog[open], [role='dialog'], [role='alertdialog']")) return true;
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** Ejemplo que pide la URL al abrir la página (validado por `readUrl`). */
function urlExample(): GraphExample | undefined {
  const { example } = readUrl(location.search);
  return EXAMPLES.find((candidate) => candidate.id === example);
}

function exampleSource(example: GraphExample): string {
  return `El ejemplo ${example.title}`;
}

const REMOTE_SOURCE = "El proyecto";

/** Estado inicial: si la URL abre un ejemplo (o es un proyecto de la API), ya se está cargando. */
function initialState(remote: boolean): ViewState {
  if (remote) return { status: "loading", source: REMOTE_SOURCE };
  const example = urlExample();
  return example ? { status: "loading", source: exampleSource(example) } : { status: "idle" };
}

/** Vista, nodo, lente y pestaña que pide la URL (validados). */
function urlTarget(remote: boolean) {
  return remote ? readViewParams(location.search) : readUrl(location.search);
}

function urlLens(remote: boolean): LensFilter {
  return urlTarget(remote).lens ?? ALL_LENSES;
}

/** La lente como parámetro: "Todo" no va en la URL. */
function lensParam(lens: LensFilter): Lens | undefined {
  return lens === ALL_LENSES ? undefined : lens;
}

function cleanUrl(mode: "push" | "replace") {
  if (mode === "push") history.pushState(null, "", location.pathname);
  else history.replaceState(null, "", location.pathname);
}

/** De qué análisis es el mapa abierto y cuándo se hizo. */
export interface OpenedMap {
  analysisId: string;
  generatedAt: Date;
}

/** Lo que las tareas necesitan del mapa abierto (ADR-064). */
export interface TaskMap {
  nodes: MapNodes;
  report: ReportData;
  /** Va al mapa con esa pieza seleccionada. */
  onShowNode: (viewId: string, nodeId: string) => void;
  onShowScreen: (screen: "map" | "report") => void;
}

/** Las tareas del proyecto: su pestaña y lo que se pinta en el informe y en cada pieza. */
export interface RemoteTasks {
  items: readonly Task[];
  /** Si ya cargaron, para no decir que no hay ninguna antes de saberlo. */
  result: ApiResult<Task[]> | undefined;
  /** Sobre el informe y el mapa, mientras se prepara el cambio de una tarea. */
  banner: ReactNode;
  render: (map: TaskMap) => ReactNode;
  renderProblem: (problem: ReportProblem, openTasks: () => void) => ReactNode;
  renderPiece: (piece: NodeDetail, openTasks: () => void) => ReactNode;
}

/** Los mapas anteriores del proyecto (ADR-066). */
export interface RemoteHistory {
  /** El mapa anterior que se ve; sin valor, el último. */
  version: string | undefined;
  /** "Atrás" lleva a otro mapa del proyecto. */
  onVersionChange: (version: string | undefined) => void;
  /** Su pestaña. `onShowNode` va a una pieza del mapa abierto. */
  render: (openedId: string | undefined, onShowNode: TaskMap["onShowNode"]) => ReactNode;
}

/** Proyecto de la API que abre el visor (ADR-034). */
export interface RemoteProject {
  workspaceId: string;
  projectId: string;
  /** El cliente del que cuelga, sobre el título (ADR-072). */
  crumbs?: readonly Crumb[];
  history?: RemoteHistory;
  /** Su pantalla Resumen (ADR-069). Sin ella, el proyecto abre el informe. */
  renderSummary?: (info: GraphInfo, onShowScreen: (screen: Screen) => void) => ReactNode;
  /** Cerrar el grafo: vuelve a la lista de proyectos. */
  onClose: () => void;
  /** Aviso sobre el mapa abierto, bajo la cabecera. */
  notice?: ReactNode;
  /** Cambios del mapa (ADR-060): en la ficha de cada pieza y, el resumen, bajo la cabecera. */
  editor?: {
    renderEdit: (detail: NodeDetail) => ReactNode;
    renderSummary: (analysisId: string) => ReactNode;
  };
  /** Arreglar los problemas del informe (ADR-061). */
  renderFix?: (map: OpenedMap, problem: ReportProblem) => ReactNode;
  /** Añadir piezas nuevas (ADR-062), sobre el informe y el mapa. */
  renderPieces?: (map: OpenedMap, hints: PieceHints) => ReactNode;
  tasks?: RemoteTasks;
  /** Envuelve el error si no se puede abrir: puede que su primer análisis esté en marcha. */
  renderProblem?: (problem: ReactNode) => ReactNode;
}

interface AppProps {
  /** Crea el servicio del grafo. Por defecto, un Web Worker; los tests usan el propio hilo. */
  createService?: () => GraphService;
  remote?: RemoteProject | undefined;
  /** El menú o la cabecera alrededor del contenido: los pinta el router. Por defecto, solo la cabecera. */
  renderFrame?:
    | ((content: ReactNode, onMap: boolean, actions: OpenActions) => ReactNode)
    | undefined;
  /** Lo que se pidió abrir en otra pantalla (ADR-074). */
  request?: OpenRequest | undefined;
  /** La página de inicio, sin ningún mapa abierto (ADR-071). Por defecto, la bienvenida. */
  renderHome?: ((actions: OpenActions) => ReactNode) | undefined;
}

export function App({
  createService = createWorkerService,
  remote,
  renderFrame = plainFrame,
  renderHome,
  request,
}: AppProps) {
  const isRemote = remote !== undefined;
  const showProblem = (problem: ReactNode) => remote?.renderProblem?.(problem) ?? problem;
  const [state, setState] = useState<ViewState>(() => initialState(isRemote));
  const [lens, setLens] = useState<LensFilter>(() => urlLens(isRemote));
  const [screen, setScreen] = useState<Screen>(() => urlTarget(isRemote).screen);
  // Ruta del proyecto: si "atrás" lleva a otra, cambia de pantalla el router, no este visor.
  const remotePath = useRef(location.pathname);
  // Copia para las funciones asíncronas, que escriben la URL tras un `await`.
  const lensRef = useRef<LensFilter>(lens);
  const screenRef = useRef<Screen>(screen);
  // Tras cambiar de pestaña, el foco va a la nueva: la anterior se desmonta con su botón.
  const [focusTab, setFocusTab] = useState(false);
  const service = useRef<GraphService | undefined>(undefined);
  // Solo cuenta la última petición: las respuestas de cargas o vistas anteriores se descartan.
  const loadRequest = useRef(0);
  const viewRequest = useRef(0);
  // Grafo abierto: su clave en el historial y, si es un ejemplo, su id (lo único que va en la URL).
  const graphKey = useRef<string | undefined>(undefined);
  const graphCount = useRef(0);
  const exampleId = useRef<string | undefined>(undefined);
  /** Última vista mostrada: de ella sale la selección al subir. */
  const shownView = useRef<LaidOutView | undefined>(undefined);

  useEffect(() => () => service.current?.dispose(), []);

  const writeHistory = (mode: HistoryMode, viewId: string, node: string | undefined) => {
    const graph = graphKey.current;
    if (mode === "none" || graph === undefined) return;
    const target = {
      view: viewId,
      node,
      lens: lensParam(lensRef.current),
      screen: screenRef.current,
      // Los elige la pestaña de cambios, que los escribe en la URL.
      compare: readCompare(location.search),
    };
    const search = remote
      ? routeSearchFor(target, remote.history?.version)
      : searchFor(exampleId.current, target);
    const url = `${location.pathname}${search}`;
    const entry = historyState({ graph, view: viewId, node, screen: screenRef.current });
    if (mode === "push") history.pushState(entry, "", url);
    else history.replaceState(entry, "", url);
  };

  /**
   * Pide una vista al worker y la muestra. Con `fallback`, si no existe (id de una URL o del
   * historial), se muestra `root` y la URL se corrige. Con `restore`, el nodo seleccionado viene de
   * la URL o del historial.
   */
  const openView = async (
    viewId: string,
    mode: HistoryMode,
    fallback: boolean,
    restore?: { node: string | undefined },
  ) => {
    const current = service.current;
    if (!current) return;
    const id = ++viewRequest.current;
    setState((s) => (s.status === "ready" ? { ...s, pending: true } : s));
    const view = await current.view(viewId);
    if (id !== viewRequest.current || current !== service.current) return;
    if (!view && fallback && viewId !== ROOT_VIEW) {
      await openView(ROOT_VIEW, mode === "push" ? "push" : "replace", false, restore);
      return;
    }
    if (!view) {
      setState((s) => (s.status === "ready" ? { ...s, pending: false, failed: true } : s));
      return;
    }
    const selected = selectionFor(shownView.current, view, restore);
    shownView.current = view;
    setState((s) =>
      s.status === "ready" ? { ...s, pending: false, failed: false, view, selected } : s,
    );
    // Si el nodo pedido no estaba en la vista, la URL se corrige también desde "atrás". Lo mismo si
    // la entrada tenía otra lente: "atrás" no cambia la lente elegida (W3).
    const inUrl = screenRef.current === "map" && (isRemote || exampleId.current !== undefined);
    const otherLens = inUrl && urlLens(isRemote) !== lensRef.current;
    const corrected =
      mode === "none" && ((restore !== undefined && restore.node !== selected) || otherLens);
    writeHistory(corrected ? "replace" : mode, view.id, selected);
  };

  /** Ficha de un nodo para el panel: la calcula el worker (D3), filtrada por la lente (W5). */
  const loadDetail = async (nodeId: string, filter: Lens | undefined) =>
    service.current?.node(nodeId, filter);

  /** Cambia la lente sin añadir entradas al historial (W3). */
  const changeLens = (next: LensFilter) => {
    if (next === lensRef.current) return;
    lensRef.current = next;
    setLens(next);
    if (state.status === "ready" && state.view) {
      writeHistory("replace", state.view.id, state.selected);
    }
  };

  const applyScreen = (next: Screen) => {
    screenRef.current = next;
    setScreen(next);
  };

  /** Cambia de pestaña con una entrada nueva: "atrás" vuelve a la anterior (F7). */
  const changeScreen = (next: Screen) => {
    if (next === screenRef.current) return;
    applyScreen(next);
    setFocusTab(true);
    // Sin vista todavía, la entrada la escribe la carga en curso, ya con esta pestaña.
    if (state.status === "ready" && state.view) writeHistory("push", state.view.id, state.selected);
  };

  /** Del informe al mapa, con el nodo seleccionado y sin una lente que esconda el problema. */
  const showNode = (viewId: string, nodeId: string) => {
    applyScreen("map");
    setFocusTab(true);
    lensRef.current = ALL_LENSES;
    setLens(ALL_LENSES);
    void openView(viewId, "push", true, { node: nodeId });
  };

  /** Selecciona un nodo (o quita la selección) sin añadir entradas al historial (D2, D5). */
  const select = (nodeId: string | undefined) => {
    if (state.status !== "ready" || !state.view) return;
    const selected = nodeId === state.selected ? undefined : nodeId;
    if (selected === state.selected) return;
    setState({ ...state, selected });
    writeHistory("replace", state.view.id, selected);
  };

  /** Navegación del usuario (clic, migas, "Subir", Esc): entrada nueva en el historial. */
  const navigate = (viewId: string) => {
    if (state.status === "ready" && state.view?.id === viewId) return;
    void openView(viewId, "push", false);
  };

  /**
   * Carga un grafo. El estado "cargando" lo pone quien la llama (salvo al abrir la página, cuando
   * ya es el inicial): aquí solo cambia tras la respuesta del worker.
   */
  const load = async (
    source: string,
    input: LoadSource,
    target: { example?: string; view?: string; node?: string; mode: "push" | "replace" },
  ) => {
    const id = ++loadRequest.current;
    viewRequest.current++;
    // Una carga nueva termina el worker anterior: cancela una validación o un layout largos.
    service.current?.dispose();
    const next = createService();
    service.current = next;
    graphKey.current = undefined;
    exampleId.current = undefined;
    shownView.current = undefined;
    const result = await next.load(input);
    if (id !== loadRequest.current) return;
    if (!result.ok) {
      next.dispose();
      service.current = undefined;
      setState({ status: "invalid", source, errors: result.errors });
      return;
    }
    graphKey.current = `${PAGE_ID}:${++graphCount.current}`;
    exampleId.current = target.example;
    setState({
      status: "ready",
      graph: graphKey.current,
      info: result.info,
      warnings: result.warnings,
      pending: true,
      failed: false,
    });
    await openView(target.view ?? ROOT_VIEW, target.mode, true, { node: target.node });
  };

  const loadExample = (
    example: GraphExample,
    target: { view: string; node?: string | undefined },
    mode: "push" | "replace",
  ) =>
    void load(
      exampleSource(example),
      { type: "example", id: example.id },
      {
        example: example.id,
        view: target.view,
        ...(target.node === undefined ? {} : { node: target.node }),
        mode,
      },
    );

  /** Abre el proyecto de la API con la vista, el nodo y la lente de la URL. */
  const loadRemote = (project: RemoteProject, mode: "push" | "replace") => {
    const { workspaceId, projectId } = project;
    const target = readViewParams(location.search);
    void load(
      REMOTE_SOURCE,
      { type: "api", workspaceId, projectId, analysisId: project.history?.version },
      { view: target.view, ...(target.node === undefined ? {} : { node: target.node }), mode },
    );
  };

  const onFile = (file: File) => {
    const source = file.name || "El archivo";
    applyScreen("report");
    setState({ status: "loading", source });
    void load(source, { type: "file", file }, { mode: "push" });
  };
  const onExample = (example: GraphExample) => {
    applyScreen("report");
    setState({ status: "loading", source: exampleSource(example) });
    loadExample(example, { view: ROOT_VIEW }, "push");
  };

  /** Vuelve a la pantalla de carga. */
  const clear = () => {
    loadRequest.current++;
    viewRequest.current++;
    service.current?.dispose();
    service.current = undefined;
    graphKey.current = undefined;
    exampleId.current = undefined;
    shownView.current = undefined;
    setFocusTab(false);
    setState({ status: "idle" });
  };
  const reset = () => {
    if (remote) {
      clear();
      remote.onClose();
      return;
    }
    // Desde un grafo abierto, entrada nueva: "atrás" vuelve a él (si es un ejemplo).
    if (state.status === "ready") cleanUrl("push");
    clear();
  };

  /** Abre lo que pide la URL. Es entrada no confiable: `readUrl` la valida (N4, ADR-009). */
  const openFromUrl = () => {
    if (remote && location.pathname !== remotePath.current) return;
    applyScreen(urlTarget(isRemote).screen);
    if (remote) {
      setState({ status: "loading", source: REMOTE_SOURCE });
      loadRemote(remote, "replace");
      return;
    }
    const example = urlExample();
    if (example) {
      setState({ status: "loading", source: exampleSource(example) });
      loadExample(example, readUrl(location.search), "replace");
      return;
    }
    clear();
    if (location.search !== "") cleanUrl("replace");
  };

  // Al abrir la página: el ejemplo de la URL (el estado ya es "cargando") o, si no hay grafo que
  // abrir, la URL limpia.
  const onStart = useEffectEvent(() => {
    if (remote) {
      loadRemote(remote, "replace");
      return;
    }
    if (request) {
      request({ onFile, onExample });
      return;
    }
    const example = urlExample();
    if (example) loadExample(example, readUrl(location.search), "replace");
    else if (location.search !== "") cleanUrl("replace");
  });
  // oxlint-disable-next-line react/set-state-in-effect -- `load` solo cambia el estado tras el await
  useEffect(() => onStart(), []);

  // "Atrás" y "adelante" (N4).
  const onPopState = useEffectEvent((event: PopStateEvent) => {
    const entry = readHistoryState(event.state);
    const target = readUrl(location.search);
    const open = service.current !== undefined && graphKey.current !== undefined;
    if (remote?.history && location.pathname === remotePath.current) {
      const version = readVersion(location.search);
      if (version !== remote.history.version) {
        remote.history.onVersionChange(version);
        return;
      }
    }
    // Una entrada del grafo abierto (también de un archivo, que no va en la URL).
    if (open && entry !== undefined && entry.graph === graphKey.current) {
      applyScreen(entry.screen);
      void openView(entry.view, "none", true, { node: entry.node });
      return;
    }
    // Otra entrada del mismo proyecto de la API: tampoco hace falta volver a cargarlo.
    if (open && remote && location.pathname === remotePath.current) {
      const params = readViewParams(location.search);
      applyScreen(params.screen);
      void openView(params.view, "replace", true, { node: params.node });
      return;
    }
    // El mismo ejemplo de otra carga de la página: no hace falta volver a cargarlo.
    if (open && target.example !== undefined && target.example === exampleId.current) {
      applyScreen(target.screen);
      void openView(target.view, "replace", true, { node: target.node });
      return;
    }
    openFromUrl();
  });
  useEffect(() => {
    const listener = (event: PopStateEvent) => onPopState(event);
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  // Esc sube un nivel (N3); en el informe no hay niveles.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (state.status !== "ready" || state.view?.parentView === undefined) return;
    if (screen !== "map") return;
    if (ignoresEscape(event.target)) return;
    event.preventDefault();
    navigate(state.view.parentView);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  const nodes = state.status === "ready" ? state.info.mapNodes : undefined;
  const taskItems = remote?.tasks?.items;
  const openTasks = useMemo(() => taskItems?.filter(isOpenTask), [taskItems]);
  const tasksByNode = useMemo(
    () => (nodes && openTasks ? countByNode(nodes, openTasks) : undefined),
    [nodes, openTasks],
  );
  const showTasks = () => changeScreen("tasks");
  // Un enlace a una pestaña que este proyecto no tiene abre el informe.
  const tab =
    (screen === "summary" && !remote?.renderSummary) ||
    (screen === "tasks" && !remote?.tasks) ||
    (screen === "changes" && !remote?.history)
      ? "report"
      : screen;
  const isOnMap = tab === "map" || tab === "report";

  // Sin saber de qué análisis es el mapa no se puede proponer nada.
  const analysisId = state.status === "ready" ? state.info.analysisId : undefined;
  const editor = analysisId === undefined ? undefined : remote?.editor;
  const renderFix = remote?.renderFix;
  const tasks = remote?.tasks;
  const opened: OpenedMap | undefined =
    state.status === "ready" && analysisId !== undefined
      ? { analysisId, generatedAt: new Date(state.info.generatedAt) }
      : undefined;

  const isReady = state.status === "ready";
  const isMap = isReady && tab === "map";

  return (
    <FramePane render={renderFrame} isMap={isMap} onFile={onFile} onExample={onExample}>
      <Page place={`${state.status} ${tab}`} isMap={isMap}>
        <div
          className={
            isMap
              ? "flex w-full flex-col lg:min-h-0 lg:flex-1"
              : `${PAGE_WIDTH} flex flex-1 flex-col`
          }
        >
          {/* Al cambiar de pestaña se monta otra vez, y el foco va a la nueva. */}
          {state.status === "ready" && (
            <ViewHeader
              key={tab}
              screen={tab}
              focusTab={focusTab}
              onScreenChange={changeScreen}
              info={state.info}
              warnings={state.warnings}
              crumbs={remote?.crumbs}
              taskCount={openTasks?.length}
              hasChanges={remote?.history !== undefined}
              hasSummary={remote?.renderSummary !== undefined}
              onClose={reset}
            />
          )}
          {/* Siempre montado: compara con el mapa que había al empezar a cargar. */}
          {remote?.notice && <div hidden={!isReady}>{remote.notice}</div>}
          {isReady && isOnMap && tasks?.banner}
          {analysisId !== undefined && editor?.renderSummary(analysisId)}
          {isReady && isOnMap && opened && remote?.renderPieces?.(opened, state.info.pieces)}
          {state.status === "ready" && !isOnMap ? (
            <div className="flex flex-col gap-5">
              {tab === "summary" && remote?.renderSummary && (
                <SummaryPane
                  render={remote.renderSummary}
                  info={state.info}
                  onShowScreen={changeScreen}
                />
              )}
              {tab === "changes" && remote?.history && (
                <HistoryTab history={remote.history} openedId={analysisId} onShowNode={showNode} />
              )}
              {tab === "tasks" && tasks && (
                <TasksTab
                  tasks={tasks}
                  nodes={state.info.mapNodes}
                  report={state.info.report}
                  onShowNode={showNode}
                  onShowScreen={changeScreen}
                />
              )}
            </div>
          ) : state.status === "ready" && tab === "report" ? (
            <ReportView
              key={state.graph}
              report={state.info.report}
              coverage={state.info.coverage}
              onShowPlace={(place) => showNode(place.viewId, place.nodeId)}
              renderFix={renderFix && opened ? (problem) => renderFix(opened, problem) : undefined}
              renderTask={tasks && ((problem) => tasks.renderProblem(problem, showTasks))}
            />
          ) : state.status === "ready" ? (
            <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:flex-row">
              {/* Desde `lg`, columna fija a la izquierda; en pantallas estrechas, plegada arriba (B5). */}
              <Sidebar key={state.graph} info={state.info} />
              <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
                <MapToolbar
                  info={state.info}
                  view={state.view}
                  pending={state.pending}
                  failed={state.failed}
                  onNavigate={navigate}
                  lens={lens}
                  onLensChange={changeLens}
                />
                {/* En pantallas estrechas, el panel va debajo del lienzo y la página se desplaza (D7). */}
                <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:flex-row">
                  <div className="relative min-h-80 flex-1 overflow-hidden rounded-xl border border-line">
                    {state.view && (
                      <GraphCanvas
                        view={state.view}
                        canEnter={canEnter}
                        onEnter={navigate}
                        selectedId={state.selected}
                        onSelect={select}
                        lens={lens}
                        tasks={tasksByNode}
                      />
                    )}
                  </div>
                  {state.view && (
                    <DetailPanel
                      key={state.graph}
                      {...panelTarget(state.view, state.selected)}
                      lens={lens}
                      loadDetail={loadDetail}
                      onEnter={navigate}
                      renderEdit={(detail) => (
                        <>
                          {editor?.renderEdit(detail)}
                          {tasks?.renderPiece(detail, showTasks)}
                        </>
                      )}
                    />
                  )}
                </div>
                <Legend lens={lens} />
              </div>
            </div>
          ) : state.status === "idle" ? (
            renderHome ? (
              <HomePane render={renderHome} onFile={onFile} onExample={onExample} />
            ) : (
              <Welcome onFile={onFile} onExample={onExample} />
            )
          ) : (
            <div className="m-auto flex w-full max-w-2xl flex-col items-center gap-5">
              {state.status === "invalid" ? (
                showProblem(
                  <ValidationErrors
                    source={state.source}
                    errors={state.errors}
                    onBack={reset}
                    {...(remote
                      ? {
                          title: "No se pudo abrir el proyecto",
                          backLabel: "Volver a los proyectos",
                        }
                      : {})}
                  />,
                )
              ) : (
                <p role="status" className="text-sm text-muted">
                  Validando {state.source}…
                </p>
              )}
            </div>
          )}
        </div>
      </Page>
    </FramePane>
  );
}

/** La pantalla que se desplaza. Siempre la misma: al cambiar de sitio empieza por arriba, con su título a la vista. */
function Page({ place, isMap, children }: { place: string; isMap: boolean; children: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  const last = useRef(place);
  useEffect(() => {
    if (last.current === place) return;
    last.current = place;
    if (main.current) main.current.scrollTop = 0;
  }, [place]);
  return (
    <main
      ref={main}
      className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${PAGE_PADDING} ${isMap ? "lg:overflow-hidden" : ""}`}
    >
      {children}
    </main>
  );
}

function plainFrame(content: ReactNode) {
  return <Frame top={<AppHeader />}>{content}</Frame>;
}

function FramePane({
  render,
  isMap,
  children,
  ...actions
}: OpenActions & {
  render: NonNullable<AppProps["renderFrame"]>;
  isMap: boolean;
  children: ReactNode;
}) {
  return render(children, isMap, actions);
}

function HomePane({
  render,
  ...actions
}: OpenActions & { render: NonNullable<AppProps["renderHome"]> }) {
  return render(actions);
}

function SummaryPane({
  render,
  info,
  onShowScreen,
}: {
  render: NonNullable<RemoteProject["renderSummary"]>;
  info: GraphInfo;
  onShowScreen: (screen: Screen) => void;
}) {
  return render(info, onShowScreen);
}

function TasksTab({ tasks, ...map }: TaskMap & { tasks: RemoteTasks }) {
  return tasks.render(map);
}

function HistoryTab({
  history: { render },
  openedId,
  onShowNode,
}: {
  history: RemoteHistory;
  openedId: string | undefined;
  onShowNode: TaskMap["onShowNode"];
}) {
  return render(openedId, onShowNode);
}

const LEGEND_KINDS = [
  ["k-frontend", "Front"],
  ["k-backend", "Back"],
  ["k-database", "Datos"],
  ["k-cloud", "Nube"],
  ["k-external", "Externo"],
] as const;

function Legend({ lens }: { lens: LensFilter }) {
  return (
    <ul
      aria-label="Leyenda"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-muted"
    >
      {LEGEND_KINDS.map(([kind, label]) => (
        <li key={kind} className={`${kind} inline-flex items-center gap-1.5`}>
          <i aria-hidden="true" className="size-2 rounded-xs bg-(--k)" />
          {label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="im-dot im-dot-ok" />
        OK
      </li>
      <li className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="im-dot im-dot-warn" />
        Atención
      </li>
      <li className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="im-dot im-dot-error" />
        Falla
      </li>
      <li className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="im-dot" />
        Sin hallazgos
      </li>
      <li className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="im-line-http" />
        HTTP sin TLS
      </li>
      {lens !== ALL_LENSES && (
        <li className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="im-line-hot" />
          Relación de {LENS_LABELS[lens].toLowerCase()}
        </li>
      )}
      <li className="sm:ml-auto">Clic en un nodo con ⤢ para entrar · Esc para subir</li>
    </ul>
  );
}
