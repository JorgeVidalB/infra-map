/**
 * Visor web (fase 4).
 * - Tarea 4.1 (ADR-021): cargar un graph.json (archivo o ejemplo) y validarlo con el contrato.
 * - Tarea 4.2 (ADR-022): validación, vistas y layout en un Web Worker; lienzo con React Flow.
 * - Tarea 4.3 (ADR-023): zoom por niveles. Se entra en cualquier nodo con hijos (N1); breadcrumb
 *   (N2); Esc sube un nivel (N3); la vista va en la URL con la History API (N4). El estado vive
 *   aquí, en `useState` (N8).
 */
import type { ValidationIssue } from "@infra-map/graph-schema";
import { SCHEMA_VERSION } from "@infra-map/graph-schema/constants";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { GraphLoader } from "./components/GraphLoader.tsx";
import { ValidationErrors } from "./components/ValidationErrors.tsx";
import { ViewHeader } from "./components/ViewHeader.tsx";
import { EXAMPLES, type GraphExample } from "./graph/examples.ts";
import type { LaidOutView, PlacedNode } from "./graph/layout.ts";
import { ROOT_VIEW } from "./graph/views.ts";
import { GraphCanvas } from "./graph-view/index.ts";
import { historyState, readHistoryState, readUrl, searchFor } from "./navigation/url.ts";
import { createWorkerService } from "./worker/client.ts";
import type { GraphInfo, GraphService, LoadSource } from "./worker/protocol.ts";

type ViewState =
  | { status: "idle" }
  | { status: "loading"; source: string }
  | { status: "invalid"; source: string; errors: ValidationIssue[] }
  | {
      status: "ready";
      info: GraphInfo;
      warnings: ValidationIssue[];
      view?: LaidOutView | undefined;
      /** Se está calculando una vista. */
      pending: boolean;
      /** La última vista pedida no se pudo calcular. */
      failed: boolean;
    };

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

/** Estado inicial: si la URL abre un ejemplo, ya se está cargando. */
function initialState(): ViewState {
  const example = urlExample();
  return example ? { status: "loading", source: exampleSource(example) } : { status: "idle" };
}

function cleanUrl(mode: "push" | "replace") {
  if (mode === "push") history.pushState(null, "", location.pathname);
  else history.replaceState(null, "", location.pathname);
}

interface AppProps {
  /** Crea el servicio del grafo. Por defecto, un Web Worker; los tests usan el propio hilo. */
  createService?: () => GraphService;
}

export function App({ createService = createWorkerService }: AppProps) {
  const [state, setState] = useState<ViewState>(initialState);
  const service = useRef<GraphService | undefined>(undefined);
  // Solo cuenta la última petición: las respuestas de cargas o vistas anteriores se descartan.
  const loadRequest = useRef(0);
  const viewRequest = useRef(0);
  // Grafo abierto: su clave en el historial y, si es un ejemplo, su id (lo único que va en la URL).
  const graphKey = useRef<string | undefined>(undefined);
  const graphCount = useRef(0);
  const exampleId = useRef<string | undefined>(undefined);

  useEffect(() => () => service.current?.dispose(), []);

  const writeHistory = (mode: HistoryMode, viewId: string) => {
    const graph = graphKey.current;
    if (mode === "none" || graph === undefined) return;
    const url = `${location.pathname}${searchFor(exampleId.current, viewId)}`;
    const entry = historyState({ graph, view: viewId });
    if (mode === "push") history.pushState(entry, "", url);
    else history.replaceState(entry, "", url);
  };

  /**
   * Pide una vista al worker y la muestra. Con `fallback`, si no existe (id de una URL o del
   * historial), se muestra `root` y la URL se corrige.
   */
  const openView = async (viewId: string, mode: HistoryMode, fallback: boolean) => {
    const current = service.current;
    if (!current) return;
    const id = ++viewRequest.current;
    setState((s) => (s.status === "ready" ? { ...s, pending: true } : s));
    const view = await current.view(viewId);
    if (id !== viewRequest.current || current !== service.current) return;
    if (!view && fallback && viewId !== ROOT_VIEW) {
      await openView(ROOT_VIEW, mode === "push" ? "push" : "replace", false);
      return;
    }
    setState((s) =>
      s.status === "ready" ? { ...s, pending: false, failed: !view, view: view ?? s.view } : s,
    );
    if (view) writeHistory(mode, view.id);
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
    target: { example?: string; view?: string; mode: "push" | "replace" },
  ) => {
    const id = ++loadRequest.current;
    viewRequest.current++;
    // Una carga nueva termina el worker anterior: cancela una validación o un layout largos.
    service.current?.dispose();
    const next = createService();
    service.current = next;
    graphKey.current = undefined;
    exampleId.current = undefined;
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
      info: result.info,
      warnings: result.warnings,
      pending: true,
      failed: false,
    });
    await openView(target.view ?? ROOT_VIEW, target.mode, true);
  };

  const loadExample = (example: GraphExample, view: string, mode: "push" | "replace") =>
    void load(
      exampleSource(example),
      { type: "example", id: example.id },
      { example: example.id, view, mode },
    );

  const onFile = (file: File) => {
    const source = file.name || "El archivo";
    setState({ status: "loading", source });
    void load(source, { type: "file", file }, { mode: "push" });
  };
  const onExample = (example: GraphExample) => {
    setState({ status: "loading", source: exampleSource(example) });
    loadExample(example, ROOT_VIEW, "push");
  };

  /** Vuelve a la pantalla de carga. */
  const clear = () => {
    loadRequest.current++;
    viewRequest.current++;
    service.current?.dispose();
    service.current = undefined;
    graphKey.current = undefined;
    exampleId.current = undefined;
    setState({ status: "idle" });
  };
  const reset = () => {
    // Desde un grafo abierto, entrada nueva: "atrás" vuelve a él (si es un ejemplo).
    if (state.status === "ready") cleanUrl("push");
    clear();
  };

  /** Abre lo que pide la URL. Es entrada no confiable: `readUrl` la valida (N4, ADR-009). */
  const openFromUrl = () => {
    const example = urlExample();
    if (example) {
      setState({ status: "loading", source: exampleSource(example) });
      loadExample(example, readUrl(location.search).view, "replace");
      return;
    }
    clear();
    if (location.search !== "") cleanUrl("replace");
  };

  // Al abrir la página: el ejemplo de la URL (el estado ya es "cargando") o, si no hay grafo que
  // abrir, la URL limpia.
  const onStart = useEffectEvent(() => {
    const example = urlExample();
    if (example) loadExample(example, readUrl(location.search).view, "replace");
    else if (location.search !== "") cleanUrl("replace");
  });
  // oxlint-disable-next-line react/set-state-in-effect -- `load` solo cambia el estado tras el await
  useEffect(() => onStart(), []);

  // "Atrás" y "adelante" (N4).
  const onPopState = useEffectEvent((event: PopStateEvent) => {
    const entry = readHistoryState(event.state);
    const target = readUrl(location.search);
    const open = service.current !== undefined && graphKey.current !== undefined;
    // Una entrada del grafo abierto (también de un archivo, que no va en la URL).
    if (open && entry !== undefined && entry.graph === graphKey.current) {
      void openView(entry.view, "none", true);
      return;
    }
    // El mismo ejemplo de otra carga de la página: no hace falta volver a cargarlo.
    if (open && target.example !== undefined && target.example === exampleId.current) {
      void openView(target.view, "replace", true);
      return;
    }
    openFromUrl();
  });
  useEffect(() => {
    const listener = (event: PopStateEvent) => onPopState(event);
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  // Esc sube un nivel (N3).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (state.status !== "ready" || state.view?.parentView === undefined) return;
    if (ignoresEscape(event.target)) return;
    event.preventDefault();
    navigate(state.view.parentView);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, []);

  return (
    <div className="flex h-screen flex-col bg-bg text-ink">
      <header className="flex items-center gap-3 px-5 py-3">
        <span
          aria-hidden="true"
          className="grid size-7 place-items-center rounded-lg bg-accent text-panel"
        >
          <svg viewBox="0 0 24 24" className="im-icon">
            <path d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
          </svg>
        </span>
        <h1 className="text-base font-semibold">Infra Map</h1>
        <p className="font-mono text-xs text-muted">contrato {SCHEMA_VERSION}</p>
      </header>
      {state.status === "ready" ? (
        <main className="flex min-h-0 flex-1 flex-col gap-3 px-5 pb-4">
          <ViewHeader
            info={state.info}
            warnings={state.warnings}
            view={state.view}
            pending={state.pending}
            failed={state.failed}
            onNavigate={navigate}
            onClose={reset}
          />
          <div className="relative min-h-80 flex-1 overflow-hidden rounded-xl border border-line">
            {state.view && <GraphCanvas view={state.view} canEnter={canEnter} onEnter={navigate} />}
          </div>
          <Legend />
        </main>
      ) : (
        <main className="flex flex-1 flex-col items-center justify-center gap-6 overflow-auto p-6">
          {state.status === "invalid" ? (
            <ValidationErrors source={state.source} errors={state.errors} onBack={reset} />
          ) : (
            <>
              <GraphLoader
                onFile={onFile}
                onExample={onExample}
                busy={state.status === "loading"}
              />
              {state.status === "loading" && (
                <p role="status" className="text-sm text-muted">
                  Validando {state.source}…
                </p>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}

const LEGEND_KINDS = [
  ["k-frontend", "Front"],
  ["k-backend", "Back"],
  ["k-database", "Datos"],
  ["k-cloud", "Nube"],
  ["k-external", "Externo"],
] as const;

function Legend() {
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
      <li className="sm:ml-auto">Clic en un nodo con ⤢ para entrar · Esc para subir</li>
    </ul>
  );
}
