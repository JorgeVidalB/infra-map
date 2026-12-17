/**
 * Pantalla de carga (tarea 4.1, ADR-021): arrastrar o elegir un graph.json, o abrir un ejemplo.
 * El archivo se lee en el navegador y nunca se envía a ningún servidor (W2).
 */
import { useId, useState, type DragEvent, type FormEvent } from "react";
import { isUuid } from "../api/ids.ts";
import { EXAMPLES, type GraphExample } from "../graph/examples.ts";

interface GraphLoaderProps {
  onFile: (file: File) => void;
  onExample: (example: GraphExample) => void;
  busy: boolean;
  /** Abrir un workspace de la API (ADR-034). Sin ella, no se ofrece: el build no tiene API. */
  onWorkspace?: ((workspaceId: string) => void) | undefined;
}

export function GraphLoader({ onFile, onExample, busy, onWorkspace }: GraphLoaderProps) {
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
          dragging ? "border-accent bg-accent-soft" : "border-line bg-panel"
        }`}
      >
        <h2 id={`${inputId}-title`} className="text-lg font-medium">
          Abre un graph.json
        </h2>
        <p className="text-sm text-muted">
          Arrástralo aquí o elígelo. Se lee en tu navegador: no se envía a ningún servidor.
        </p>
        <label
          htmlFor={inputId}
          className="cursor-pointer rounded-lg bg-accent px-4 py-2 text-sm font-medium text-panel hover:brightness-110 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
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
        <h2 className="text-sm font-medium text-muted">O prueba con un ejemplo</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {EXAMPLES.map((example) => (
            <li key={example.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onExample(example)}
                className="flex h-full w-full flex-col gap-1 rounded-lg border border-line bg-panel p-3 text-left shadow-sm hover:border-accent disabled:opacity-50"
              >
                <span className="font-medium">{example.title}</span>
                <span className="text-xs text-muted">{example.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {onWorkspace && <WorkspaceForm onWorkspace={onWorkspace} />}
    </section>
  );
}

function WorkspaceForm({ onWorkspace }: { onWorkspace: (workspaceId: string) => void }) {
  const id = useId();
  const [invalid, setInvalid] = useState(false);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("workspace");
    const workspaceId = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (!isUuid(workspaceId)) {
      setInvalid(true);
      return;
    }
    onWorkspace(workspaceId);
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2" noValidate>
      <label htmlFor={id} className="text-sm font-medium text-muted">
        O abre un workspace de la API
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          name="workspace"
          autoComplete="off"
          spellCheck={false}
          placeholder="id del workspace"
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={() => setInvalid(false)}
          className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-2 font-mono text-sm"
        />
        <button
          type="submit"
          className="rounded-lg border border-line bg-panel px-4 py-2 text-sm font-medium hover:border-accent"
        >
          Abrir
        </button>
      </div>
      {invalid && (
        <p id={`${id}-error`} className="text-xs text-err">
          El id del workspace es un UUID (8-4-4-4-12 caracteres hexadecimales).
        </p>
      )}
    </form>
  );
}
