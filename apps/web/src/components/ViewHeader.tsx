/**
 * Cabecera de un mapa abierto (ADR-072): título de la pestaña, proyecto, pestañas y avisos de validación. Y la
 * barra del lienzo (tarea 4.2, ADR-022): vista actual con su nivel, "Subir un nivel" y recuentos (de `summarize`).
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
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import type { ValidationIssue } from "@infra-map/graph-schema";
import { LENSES } from "@infra-map/graph-schema/constants";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import type { LaidOutView } from "../graph/layout.ts";
import { hasCoverageIssues } from "../graph/coverage.ts";
import { ALL_LENSES, viewLensTotals, type LensFilter } from "../graph/lenses.ts";
import { LENS_LABELS } from "../graph/summary.ts";
import type { ViewCrumb } from "../graph/views.ts";
import type { Screen } from "../navigation/url.ts";
import type { GraphInfo } from "../worker/protocol.ts";
import { plural } from "./plural.ts";
import { PageHeader, SECONDARY, SMALL } from "./ui.tsx";

export interface Crumb {
  key: string;
  link: ReactNode;
}

interface ViewHeaderProps {
  info: GraphInfo;
  warnings: readonly ValidationIssue[];
  screen: Screen;
  onScreenChange: (screen: Screen) => void;
  /** Las pantallas de encima (ADR-072). */
  crumbs?: readonly Crumb[] | undefined;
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

interface MapToolbarProps {
  info: GraphInfo;
  view: LaidOutView | undefined;
  pending: boolean;
  failed: boolean;
  /** Ir a una vista de la ruta (migas y "Subir un nivel"). */
  onNavigate: (viewId: string) => void;
  lens: LensFilter;
  onLensChange: (lens: LensFilter) => void;
}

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

/** El título de la pestaña, su proyecto y las pestañas: igual en todas, también en el mapa (ADR-072). */
export function ViewHeader({
  info,
  warnings,
  screen,
  onScreenChange,
  crumbs,
  focusTab,
  taskCount,
  hasChanges = false,
  hasSummary = false,
  onClose,
}: ViewHeaderProps) {
  return (
    <>
      <PageHeader
        title={SCREENS.find(({ id }) => id === screen)?.label ?? ""}
        text={`${info.project.name} · Analizado el ${dateFormat.format(new Date(info.generatedAt))}`}
        crumbs={crumbs}
        actions={
          <button type="button" onClick={onClose} className={SECONDARY}>
            Abrir otro
          </button>
        }
      >
        <ScreenTabs
          screen={screen}
          focusOnMount={focusTab}
          taskCount={taskCount}
          hasChanges={hasChanges}
          hasSummary={hasSummary}
          onChange={onScreenChange}
        />
      </PageHeader>
      {warnings.length > 0 && (
        <ul className="mt-5 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">
          {warnings.map((warning) => (
            <li key={`${warning.path}:${warning.message}`}>{warning.message}</li>
          ))}
        </ul>
      )}
      <div className="h-5 shrink-0" />
    </>
  );
}

/** Sobre el lienzo: la ruta, el nivel, los datos del análisis y el selector de lentes. */
export function MapToolbar({
  info,
  view,
  pending,
  failed,
  onNavigate,
  lens,
  onLensChange,
}: MapToolbarProps) {
  const { summary } = info;
  const level = view?.trail.length ?? 1;
  const parent = view?.parentView;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {view && <Breadcrumb trail={view.trail} onNavigate={onNavigate} />}
        {parent !== undefined && (
          <button type="button" onClick={() => onNavigate(parent)} className={SMALL}>
            ← Subir un nivel
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {hasCoverageIssues(info.coverage) && <CoverageNotice info={info} />}
          <p className="text-xs text-muted">
            {plural(summary.nodeCount, "nodo", "nodos")} ·{" "}
            {plural(summary.edgeCount, "relación", "relaciones")} ·{" "}
            {plural(summary.findingCount, "hallazgo", "hallazgos")}
          </p>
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
          {info.generator.name} {info.generator.version} · contrato {info.schemaVersion}
        </p>
        {pending && <p role="status">Calculando la vista…</p>}
        <LensPicker lens={lens} available={info.lenses} view={view} onChange={onLensChange} />
        {failed && (
          <p role="alert" className="text-err">
            No se pudo calcular la vista.
          </p>
        )}
      </div>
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
      className="mt-4 flex flex-wrap border-b sm:gap-x-1 border-line text-muted"
    >
      {SCREENS.filter(({ id }) => isShown(id)).map(({ id, label }) => (
        <button
          key={id}
          ref={screen === id ? active : undefined}
          type="button"
          aria-pressed={screen === id}
          onClick={() => onChange(id)}
          className={`-mb-px min-h-11 border-b-2 px-2 text-sm sm:px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${screen === id ? "border-accent font-semibold text-accent" : "border-transparent hover:text-ink"}`}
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
