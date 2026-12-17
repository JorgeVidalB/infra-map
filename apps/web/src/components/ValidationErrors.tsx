/**
 * Errores de validación de un graph.json (tarea 4.1). Muestra la ruta (JSON Pointer) y el mensaje
 * del validador, nunca el contenido del archivo. Todo se pinta como texto de React (ADR-009).
 */
import type { ValidationIssue } from "@infra-map/graph-schema";

interface ValidationErrorsProps {
  source: string;
  errors: readonly ValidationIssue[];
  onBack: () => void;
  /** Título en lugar de "‹source› no es un graph.json válido" (un proyecto de la API, ADR-034). */
  title?: string | undefined;
  backLabel?: string | undefined;
}

export function ValidationErrors({
  source,
  errors,
  onBack,
  title,
  backLabel = "Probar con otro archivo",
}: ValidationErrorsProps) {
  return (
    <section
      role="alert"
      aria-labelledby="validation-title"
      className="flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-err/40 bg-err-soft p-6"
    >
      <h2 id="validation-title" className="text-lg font-medium text-err">
        {title ?? `${source} no es un graph.json válido`}
      </h2>
      <p className="text-sm text-ink">
        {errors.length === 1 ? "1 problema" : `${errors.length} problemas`} (se muestran como mucho
        100):
      </p>
      <ul className="max-h-80 space-y-1 overflow-auto font-mono text-xs">
        {errors.map((error, i) => (
          // La misma ruta puede repetirse con mensajes distintos: el índice desambigua.
          // oxlint-disable-next-line react/no-array-index-key -- lista estática, no se reordena
          <li key={i} className="flex gap-3">
            <span className="shrink-0 text-err">{error.path}</span>
            <span className="text-ink">{error.message}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onBack}
        className="self-start rounded-md border border-err/50 bg-panel px-3 py-1.5 text-sm text-err hover:bg-err/10"
      >
        {backLabel}
      </button>
    </section>
  );
}
