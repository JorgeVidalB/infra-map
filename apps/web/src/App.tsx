/**
 * Visor web (fase 4).
 * - Tarea 4.1 (ADR-021): cargar un graph.json (archivo o ejemplo) y validarlo con el contrato.
 * - Tarea 4.2 (ADR-022): validación, vistas y layout en un Web Worker; lienzo con React Flow para
 *   los niveles 1 y 2. El breadcrumb, la URL, Esc y las transiciones llegan en la 4.3.
 */
import type { ValidationIssue } from "@infra-map/graph-schema";
import { SCHEMA_VERSION } from "@infra-map/graph-schema/constants";
import { useEffect, useRef, useState } from "react";
import { GraphLoader } from "./components/GraphLoader.tsx";
import { ValidationErrors } from "./components/ValidationErrors.tsx";
import { ViewHeader } from "./components/ViewHeader.tsx";
import type { GraphExample } from "./graph/examples.ts";
import type { LaidOutView, PlacedNode } from "./graph/layout.ts";
import { ROOT_VIEW } from "./graph/views.ts";
import { GraphCanvas } from "./graph-view/index.ts";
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

/** En la 4.2 solo se entra en nodos de nivel 1 (se ve el nivel 2). La 4.3 abre el resto. */
const MAX_ENTER_LEVEL = 1;

/** Fuera del componente: es estable entre renders (el lienzo memoiza con ella). */
function canEnter(node: PlacedNode): boolean {
  return node.hasChildren && node.level <= MAX_ENTER_LEVEL;
}

interface AppProps {
  /** Crea el servicio del grafo. Por defecto, un Web Worker; los tests usan el propio hilo. */
  createService?: () => GraphService;
}

export function App({ createService = createWorkerService }: AppProps) {
  const [state, setState] = useState<ViewState>({ status: "idle" });
  const service = useRef<GraphService | undefined>(undefined);
  // Solo cuenta la última petición: las respuestas de cargas o vistas anteriores se descartan.
  const loadRequest = useRef(0);
  const viewRequest = useRef(0);

  useEffect(() => () => service.current?.dispose(), []);

  const openView = async (viewId: string) => {
    const current = service.current;
    if (!current) return;
    const id = ++viewRequest.current;
    setState((s) => (s.status === "ready" ? { ...s, pending: true } : s));
    const view = await current.view(viewId);
    if (id !== viewRequest.current || current !== service.current) return;
    setState((s) =>
      s.status === "ready" ? { ...s, pending: false, failed: !view, view: view ?? s.view } : s,
    );
  };

  const load = async (source: string, input: LoadSource) => {
    const id = ++loadRequest.current;
    // Una carga nueva termina el worker anterior: cancela una validación o un layout largos.
    service.current?.dispose();
    const next = createService();
    service.current = next;
    setState({ status: "loading", source });
    const result = await next.load(input);
    if (id !== loadRequest.current) return;
    if (!result.ok) {
      next.dispose();
      service.current = undefined;
      setState({ status: "invalid", source, errors: result.errors });
      return;
    }
    setState({
      status: "ready",
      info: result.info,
      warnings: result.warnings,
      pending: true,
      failed: false,
    });
    await openView(ROOT_VIEW);
  };

  const onFile = (file: File) => void load(file.name || "El archivo", { type: "file", file });
  const onExample = (example: GraphExample) =>
    void load(`El ejemplo ${example.title}`, { type: "example", id: example.id });
  const reset = () => {
    loadRequest.current++;
    viewRequest.current++;
    service.current?.dispose();
    service.current = undefined;
    setState({ status: "idle" });
  };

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
            onUp={(viewId) => void openView(viewId)}
            onClose={reset}
          />
          <div className="relative min-h-80 flex-1 overflow-hidden rounded-xl border border-line">
            {state.view && (
              <GraphCanvas
                view={state.view}
                canEnter={canEnter}
                onEnter={(nodeId) => void openView(nodeId)}
              />
            )}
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
      <li className="sm:ml-auto">Clic en un nodo con ⤢ para entrar</li>
    </ul>
  );
}
