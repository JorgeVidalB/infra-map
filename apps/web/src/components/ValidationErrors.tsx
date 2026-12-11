/**
 * Errores de validación de un graph.json (tarea 4.1). Muestra la ruta (JSON Pointer) y el mensaje
 * del validador, nunca el contenido del archivo. Todo se pinta como texto de React (ADR-009).
 */
import type { ValidationIssue } from "@infra-map/graph-schema";

interface ValidationErrorsProps {
  source: string;
  errors: readonly ValidationIssue[];
  onBack: () => void;
}

export function ValidationErrors({ source, errors, onBack }: ValidationErrorsProps) {
  return (
    <section
      role="alert"
      aria-labelledby="validation-title"
      className="flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-red-500/40 bg-red-950/30 p-6"
    >
      <h2 id="validation-title" className="text-lg font-medium text-red-200">
        {source} no es un graph.json válido
      </h2>
      <p className="text-sm text-red-200/80">
        {errors.length === 1 ? "1 problema" : `${errors.length} problemas`} (se muestran como mucho
        100):
      </p>
      <ul className="max-h-80 space-y-1 overflow-auto font-mono text-xs">
        {errors.map((error, i) => (
          // La misma ruta puede repetirse con mensajes distintos: el índice desambigua.
          // oxlint-disable-next-line react/no-array-index-key -- lista estática, no se reordena
          <li key={i} className="flex gap-3">
            <span className="shrink-0 text-red-300">{error.path}</span>
            <span className="text-red-100">{error.message}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onBack}
        className="self-start rounded-md border border-red-400/50 px-3 py-1.5 text-sm text-red-100 hover:bg-red-400/10"
      >
        Probar con otro archivo
      </button>
    </section>
  );
}
