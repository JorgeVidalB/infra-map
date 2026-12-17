/**
 * Lista de partes sin entender (tarea 6A.1, ADR-038, K6), para la barra lateral y el panel de
 * detalle. Cada hueco dice dónde, por qué, en qué lenguaje y cuántos archivos.
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React. Las
 * rutas no se convierten en enlaces.
 */
import { COVERAGE_REASON_LABELS, type ViewGap } from "../graph/coverage.ts";

function files(count: number): string {
  return `${count} ${count === 1 ? "archivo" : "archivos"}`;
}

export function CoverageGaps({ gaps }: { gaps: readonly ViewGap[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {gaps.map((gap) => (
        <li
          key={`${gap.path}\0${gap.reason}\0${gap.language ?? ""}`}
          className="flex flex-col gap-0.5"
        >
          <span className="font-mono text-sm break-all">{gap.path}</span>
          <span className="text-xs break-words text-muted">
            {[COVERAGE_REASON_LABELS[gap.reason], gap.language, files(gap.files)]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}
