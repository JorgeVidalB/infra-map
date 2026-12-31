/**
 * Cabecera del lienzo (tarea 4.2, ADR-022): proyecto, vista actual con su nivel, "Subir un nivel",
 * recuentos (de `summarize`) y avisos de validación.
 *
 * Tarea 4.3 (ADR-023, N2): breadcrumb con la ruta que calcula el worker (`view.trail`). Cada miga es
 * un botón salvo la actual, que lleva `aria-current`. La raíz se llama "‹proyecto› · contexto".
 *
 * Tarea 5.4 (ADR-030, W5–W6): selector de lentes. Botones con `aria-pressed` en un grupo (no hay
 * paneles de pestaña); cada lente muestra las alertas de los nodos de la vista, y una lente sin
 * datos en el grafo lo dice en texto.
 *
 * Tarea 6A.1 (ADR-038, K6): aviso de cobertura si hay partes sin analizar o el análisis se cortó;
 * el detalle está en la barra lateral.
 *
 * Tarea 6B.1 (ADR-047, F7): pestañas "Informe" y "Mapa". Con el informe solo quedan el proyecto, las
 * pestañas, la fecha y los avisos: el resto es del mapa.
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import type { ValidationIssue } from "@infra-map/graph-schema";
import { LENSES } from "@infra-map/graph-schema/constants";
import { useEffect, useEffectEvent, useRef } from "react";
import type { LaidOutView } from "../graph/layout.ts";
import { hasCoverageIssues } from "../graph/coverage.ts";
import { ALL_LENSES, viewLensTotals, type LensFilter } from "../graph/lenses.ts";
import { LENS_LABELS } from "../graph/summary.ts";
import type { ViewCrumb } from "../graph/views.ts";
import type { Screen } from "../navigation/url.ts";
import type { GraphInfo } from "../worker/protocol.ts";
import { plural } from "./plural.ts";

interface CommonProps {
  info: GraphInfo;
  warnings: readonly ValidationIssue[];
  onScreenChange: (screen: Screen) => void;
  /** Pone el foco en la pestaña activa al montarse (se acaba de cambiar de pestaña). */
  focusTab: boolean;
  /** Tareas sin cerrar (ADR-064); sin valor no hay pestaña de tareas. */
  taskCount?: number | undefined;
  /** Tiene historial (ADR-066). */
  hasChanges?: boolean | undefined;
  /** Tiene resumen (ADR-069). */
  hasSummary?: boolean | undefined;
  onClose: () => void;
}

interface MapProps {
  screen: "map";
  view?: LaidOutView | undefined;
  pending: boolean;
  failed: boolean;
  /** Ir a una vista de la ruta (migas y "Subir un nivel"). */
  onNavigate: (viewId: string) => void;
  lens: LensFilter;
  onLensChange: (lens: LensFilter) => void;
}

type ViewHeaderProps = CommonProps & (MapProps | { screen: Exclude<Screen, "map"> });

function CoverageNotice({ info }: { info: GraphInfo }) {
  const gaps = info.coverage?.gapCount ?? 0;
  const text =
    gaps === 0
      ? "Análisis parcial"
      : `${gaps} ${gaps === 1 ? "parte sin analizar" : "partes sin analizar"}`;
  return (
    <p
      title="Detalle en la sección Cobertura del panel del proyecto"
      className="rounded-md border border-warn/30 bg-warn-soft px-2 py-0.5 text-xs text-warn"
    >
      {text}
    </p>
  );
}

const LEVEL_NAMES = ["Sistema", "Contenedores", "Componentes", "Detalle"] as const;

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

export function ViewHeader(props: ViewHeaderProps) {
  const { info, warnings, screen, onScreenChange, focusTab, taskCount, onClose } = props;
  const { summary } = info;
  const map = props.screen === "map" ? props : undefined;
  const view = map?.view;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-lg font-semibold break-words">{info.project.name}</h2>
        <ScreenTabs
          screen={screen}
          focusOnMount={focusTab}
          taskCount={taskCount}
          hasChanges={props.hasChanges === true}
          hasSummary={props.hasSummary === true}
          onChange={onScreenChange}
        />
        {map && view && <Breadcrumb trail={view.trail} onNavigate={map.onNavigate} />}
        {map && view?.parentView !== undefined && (
          <button
            type="button"
            onClick={() => view.parentView !== undefined && map.onNavigate(view.parentView)}
            className="rounded-lg border border-line bg-panel px-3 py-1 text-sm hover:border-accent hover:text-accent"
          >
            ← Subir un nivel
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          {map && hasCoverageIssues(info.coverage) && <CoverageNotice info={info} />}
          {map && (
            <p className="text-xs text-muted">
              {plural(summary.nodeCount, "nodo", "nodos")} ·{" "}
              {plural(summary.edgeCount, "relación", "relaciones")} ·{" "}
              {plural(summary.findingCount, "hallazgo", "hallazgos")}
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-panel px-3 py-1 text-sm hover:border-accent hover:text-accent"
          >
            Abrir otro
          </button>
        </div>
      </div>

      {map ? (
        <MapBar info={info} map={map} />
      ) : (
        <p className="text-xs text-muted">
          Analizado el {dateFormat.format(new Date(info.generatedAt))}
        </p>
      )}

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

/** Nivel, datos del análisis y selector de lentes: solo en el mapa. */
function MapBar({ info, map }: { info: GraphInfo; map: MapProps }) {
  const { view, pending, failed, lens, onLensChange } = map;
  const level = view?.trail.length ?? 1;
  return (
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
      <LensPicker lens={lens} available={info.lenses} view={view} onChange={onLensChange} />
      {failed && (
        <p role="alert" className="text-err">
          No se pudo calcular la vista.
        </p>
      )}
    </div>
  );
}

const SCREENS: readonly { id: Screen; label: string }[] = [
  { id: "summary", label: "Resumen" },
  { id: "report", label: "Informe" },
  { id: "map", label: "Mapa" },
  { id: "tasks", label: "Tareas" },
  { id: "changes", label: "Cambios" },
];

function ScreenTabs({
  screen,
  focusOnMount,
  taskCount,
  hasChanges,
  hasSummary,
  onChange,
}: {
  screen: Screen;
  focusOnMount: boolean;
  taskCount: number | undefined;
  hasChanges: boolean;
  hasSummary: boolean;
  onChange: (screen: Screen) => void;
}) {
  const active = useRef<HTMLButtonElement>(null);
  const onMount = useEffectEvent(() => {
    if (focusOnMount) active.current?.focus();
  });
  useEffect(() => onMount(), []);
  const isShown = (id: Screen) => {
    if (id === "summary") return hasSummary;
    if (id === "tasks") return taskCount !== undefined;
    return id !== "changes" || hasChanges;
  };
  return (
    <div
      role="group"
      aria-label="Pantalla"
      className="flex flex-wrap gap-0.5 rounded-lg bg-sunken p-0.5 text-muted"
    >
      {SCREENS.filter(({ id }) => isShown(id)).map(({ id, label }) => (
        <button
          key={id}
          ref={screen === id ? active : undefined}
          type="button"
          aria-pressed={screen === id}
          onClick={() => onChange(id)}
          className={`rounded-md px-3 py-1 text-sm hover:text-ink focus-visible:outline-2 focus-visible:outline-accent ${screen === id ? LENS_BUTTON_ON : ""}`}
        >
          {label}
          {id === "tasks" && taskCount !== undefined && taskCount > 0 && ` (${taskCount})`}
        </button>
      ))}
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

const LENS_BUTTON =
  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs hover:text-ink focus-visible:outline-2 focus-visible:outline-accent";
const LENS_BUTTON_ON = "bg-panel font-medium text-ink shadow-sm";

function LensPicker({
  lens,
  available,
  view,
  onChange,
}: {
  lens: LensFilter;
  available: readonly string[];
  view: LaidOutView | undefined;
  onChange: (lens: LensFilter) => void;
}) {
  const totals = viewLensTotals(view?.nodes ?? []);
  return (
    <div
      role="group"
      aria-label="Lente"
      className="flex flex-wrap gap-0.5 rounded-lg bg-sunken p-0.5 text-muted sm:ml-auto"
    >
      <button
        type="button"
        aria-pressed={lens === ALL_LENSES}
        onClick={() => onChange(ALL_LENSES)}
        className={`${LENS_BUTTON} ${lens === ALL_LENSES ? LENS_BUTTON_ON : ""}`}
      >
        Todo
      </button>
      {LENSES.map((id) => {
        const { alerts, worst } = totals[id];
        const empty = !available.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={lens === id}
            onClick={() => onChange(id)}
            title={empty ? "Sin datos de esta lente en el grafo" : undefined}
            className={`${LENS_BUTTON} ${lens === id ? LENS_BUTTON_ON : ""}`}
          >
            {LENS_LABELS[id]}
            {empty && (
              <>
                <span aria-hidden="true" className="font-mono">
                  –
                </span>
                <span className="sr-only"> (sin datos)</span>
              </>
            )}
            {alerts > 0 && (
              <span className={`im-badge im-badge-${worst ?? "warn"}`}>
                {alerts}
                <span className="sr-only"> {alerts === 1 ? "alerta" : "alertas"}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
