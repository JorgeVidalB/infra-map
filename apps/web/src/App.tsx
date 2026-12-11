/**
 * Visor web (fase 4). Tarea 4.1 (ADR-021): cargar un graph.json (archivo o ejemplo), validarlo
 * con el contrato y mostrar un resumen. El lienzo llega en la 4.2.
 */
import { parseGraphJson, SCHEMA_VERSION, type ValidationResult } from "@infra-map/graph-schema";
import { useRef, useState } from "react";
import { GraphLoader } from "./components/GraphLoader.tsx";
import { GraphSummary } from "./components/GraphSummary.tsx";
import { ValidationErrors } from "./components/ValidationErrors.tsx";
import type { GraphExample } from "./graph/examples.ts";
import { readGraphFile } from "./graph/read-graph-file.ts";

type ViewState =
  | { status: "idle" }
  | { status: "loading"; source: string }
  | { status: "done"; source: string; result: ValidationResult };

/** Deja pintar el estado "Validando…" antes del trabajo síncrono de validar (W5). */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function failure(message: string): ValidationResult {
  return { ok: false, errors: [{ path: "/", message }], warnings: [] };
}

export function App() {
  const [state, setState] = useState<ViewState>({ status: "idle" });
  // Solo cuenta la última carga: si se abre otra antes de terminar, la anterior se descarta.
  const request = useRef(0);

  const load = async (source: string, read: () => Promise<ValidationResult>) => {
    const id = ++request.current;
    setState({ status: "loading", source });
    await nextFrame();
    let result: ValidationResult;
    try {
      result = await read();
    } catch {
      // Sin el mensaje del error: puede citar el contenido del archivo.
      result = failure("no se pudo leer el archivo");
    }
    if (id === request.current) setState({ status: "done", source, result });
  };

  const onFile = (file: File) => void load(file.name || "El archivo", () => readGraphFile(file));
  const onExample = (example: GraphExample) =>
    void load(`El ejemplo ${example.title}`, async () => parseGraphJson(await example.load()));
  const reset = () => {
    request.current++;
    setState({ status: "idle" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-baseline gap-3 border-b border-slate-800 px-6 py-4">
        <h1 className="text-xl font-semibold">Infra Map</h1>
        <p className="text-xs text-slate-500">contrato {SCHEMA_VERSION}</p>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6">
        {state.status === "done" && state.result.ok ? (
          <GraphSummary
            graph={state.result.graph}
            warnings={state.result.warnings}
            onClose={reset}
          />
        ) : state.status === "done" && !state.result.ok ? (
          <ValidationErrors source={state.source} errors={state.result.errors} onBack={reset} />
        ) : (
          <>
            <GraphLoader onFile={onFile} onExample={onExample} busy={state.status === "loading"} />
            {state.status === "loading" && (
              <p role="status" className="text-sm text-slate-400">
                Validando {state.source}…
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
