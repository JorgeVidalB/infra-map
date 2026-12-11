/**
 * Cabecera del lienzo (tarea 4.2, ADR-022): proyecto, vista actual con su nivel, "Subir un nivel",
 * recuentos (de `summarize`) y avisos de validación.
 *
 * Tarea 4.3 (ADR-023, N2): breadcrumb con la ruta que calcula el worker (`view.trail`). Cada miga es
 * un botón salvo la actual, que lleva `aria-current`. La raíz se llama "‹proyecto› · contexto".
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import type { ValidationIssue } from "@infra-map/graph-schema";
import type { LaidOutView } from "../graph/layout.ts";
import type { ViewCrumb } from "../graph/views.ts";
import type { GraphInfo } from "../worker/protocol.ts";

interface ViewHeaderProps {
  info: GraphInfo;
  warnings: readonly ValidationIssue[];
  view?: LaidOutView | undefined;
  pending: boolean;
  failed: boolean;
  /** Ir a una vista de la ruta (migas y "Subir un nivel"). */
  onNavigate: (viewId: string) => void;
  onClose: () => void;
}

const LEVEL_NAMES = ["Sistema", "Contenedores", "Componentes", "Detalle"] as const;

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

export function ViewHeader({
  info,
  warnings,
  view,
  pending,
  failed,
  onNavigate,
  onClose,
}: ViewHeaderProps) {
  const level = view?.trail.length ?? 1;
  const { summary } = info;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold break-words">{info.project.name}</h2>
        {view && <Breadcrumb trail={view.trail} onNavigate={onNavigate} />}
        {view?.parentView !== undefined && (
          <button
            type="button"
            onClick={() => view.parentView !== undefined && onNavigate(view.parentView)}
            className="rounded-lg border border-line bg-panel px-3 py-1 text-sm hover:border-accent hover:text-accent"
          >
            ← Subir un nivel
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <p className="text-xs text-muted">
            {summary.nodeCount} nodos · {summary.edgeCount} relaciones · {summary.findingCount}{" "}
            hallazgos
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-panel px-3 py-1 text-sm hover:border-accent hover:text-accent"
          >
            Abrir otro
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <p className="flex items-center gap-2">
          <span aria-hidden="true" className="flex gap-0.5">
            {LEVEL_NAMES.map((name, i) => (
              <i
                key={name}
                className={`h-1 w-4 rounded-full ${i < level ? "bg-accent" : "bg-line"}`}
              />
            ))}
          </span>
          Nivel {level} · {LEVEL_NAMES[level - 1] ?? ""}
        </p>
        <p>
          {info.generator.name} {info.generator.version} ·{" "}
          {dateFormat.format(new Date(info.generatedAt))} · contrato {info.schemaVersion}
        </p>
        {pending && <p role="status">Calculando la vista…</p>}
        {failed && (
          <p role="alert" className="text-err">
            No se pudo calcular la vista.
          </p>
        )}
      </div>

      {warnings.length > 0 && (
        <ul className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">
          {warnings.map((warning) => (
            <li key={`${warning.path}:${warning.message}`}>{warning.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** La primera miga es siempre la raíz (se mira la posición: un nodo podría llamarse `root`). */
function crumbLabel(crumb: ViewCrumb, i: number): string {
  return i === 0 ? `${crumb.name} · contexto` : crumb.name;
}

function Breadcrumb({
  trail,
  onNavigate,
}: {
  trail: readonly ViewCrumb[];
  onNavigate: (viewId: string) => void;
}) {
  return (
    <nav aria-label="Ruta">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted">
        {trail.map((crumb, i) => (
          <li key={crumb.id} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden="true">/</span>}
            {i === trail.length - 1 ? (
              <span aria-current="page" className="px-1 font-medium text-ink break-words">
                {crumbLabel(crumb, i)}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate(crumb.id)}
                className="rounded px-1 break-words hover:text-accent"
              >
                {crumbLabel(crumb, i)}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
