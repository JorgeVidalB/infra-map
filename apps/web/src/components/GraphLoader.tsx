/**
 * Pantalla de carga (tarea 4.1, ADR-021): arrastrar o elegir un graph.json, o abrir un ejemplo.
 * El archivo se lee en el navegador y nunca se envía a ningún servidor (W2).
 */
import { useId, useState, type DragEvent } from "react";
import { EXAMPLES, type GraphExample } from "../graph/examples.ts";

interface GraphLoaderProps {
  onFile: (file: File) => void;
  onExample: (example: GraphExample) => void;
  busy: boolean;
}

export function GraphLoader({ onFile, onExample, busy }: GraphLoaderProps) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    // Si se sueltan varios archivos, solo se lee el primero.
    const file = event.dataTransfer.files[0];
    if (file && !busy) onFile(file);
  };

  return (
    <section aria-labelledby={`${inputId}-title`} className="flex w-full max-w-xl flex-col gap-6">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        data-testid="drop-zone"
        className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center transition-colors ${
          dragging ? "border-sky-400 bg-sky-400/10" : "border-slate-700 bg-slate-900/60"
        }`}
      >
        <h2 id={`${inputId}-title`} className="text-lg font-medium">
          Abre un graph.json
        </h2>
        <p className="text-sm text-slate-400">
          Arrástralo aquí o elígelo. Se lee en tu navegador: no se envía a ningún servidor.
        </p>
        <label
          htmlFor={inputId}
          className="cursor-pointer rounded-md bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
        >
          Elegir archivo
          <input
            id={inputId}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Se vacía para poder volver a elegir el mismo archivo.
              event.target.value = "";
              if (file) onFile(file);
            }}
          />
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-slate-300">O prueba con un ejemplo</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {EXAMPLES.map((example) => (
            <li key={example.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onExample(example)}
                className="flex h-full w-full flex-col gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-left hover:border-slate-600 disabled:opacity-50"
              >
                <span className="font-medium">{example.title}</span>
                <span className="text-xs text-slate-400">{example.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
