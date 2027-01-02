/**
 * La pantalla Resumen de un proyecto (ADR-069): cómo está y qué toca hacer, con un enlace a cada pantalla. Solo
 * lectura. Cada bloque carga por su cuenta: si uno falla, los demás se ven igual.
 *
 * Los nombres vienen del mapa, que no es de confianza (ADR-009): se pintan como texto.
 */
import { NOT_REVIEWED_SHORT, quietTitle } from "@infra-map/graph-schema/review";
import { useCallback, useId, type ReactNode } from "react";
import type { RemoteTasks } from "../App.tsx";
import type { ApiClient } from "../api/client.ts";
import { isOpenTask, type Task } from "../api/parse.ts";
import { plural } from "../components/plural.ts";
import { LEVEL_LABELS, LEVEL_STYLES, LIGHT_STYLES } from "../components/report-styles.ts";
import { formatDate, Loaded, SMALL, useResource } from "../components/ui.tsx";
import { changesText, type SavedMap } from "../graph/changes.ts";
import { shallowLanguages, type CoverageData } from "../graph/coverage.ts";
import { reportText, tasksText } from "../graph/health.ts";
import type { NameList, OverviewData } from "../graph/overview.ts";
import type { ReportData } from "../graph/report.ts";
import type { Screen } from "../navigation/url.ts";
import type { GraphInfo } from "../worker/protocol.ts";

/** Problemas y tecnologías que caben en el resumen. */
const TOP_PROBLEMS = 3;
const TOP_TECH = 6;

interface SummaryProps {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
  info: GraphInfo;
  tasks: RemoteTasks["result"];
  onShowScreen: (screen: Screen) => void;
  /** Enlaces a sus pantallas; el texto del primero depende de si ya hay alguna revisión. */
  renderReviewsLink: (hasReviews: boolean) => ReactNode;
  deliveriesLink: ReactNode;
}

export function SummaryTab({
  client,
  workspaceId,
  projectId,
  info,
  tasks,
  onShowScreen,
  renderReviewsLink,
  deliveriesLink,
}: SummaryProps) {
  const maps = useResource(
    useCallback(() => client.savedMaps(workspaceId, projectId), [client, workspaceId, projectId]),
  ).result;
  const reviews = useResource(
    useCallback(() => client.reviews(workspaceId, projectId), [client, workspaceId, projectId]),
  ).result;
  const deliveries = useResource(
    useCallback(() => client.deliveries(workspaceId, projectId), [client, workspaceId, projectId]),
  ).result;
  const open = (screen: Screen, label: string) => (
    <button type="button" className={SMALL} onClick={() => onShowScreen(screen)}>
      {label}
    </button>
  );
  return (
    <div className="grid w-full gap-5 sm:grid-cols-2 xl:grid-cols-4">
      <Status report={info.report} coverage={info.coverage} />
      <Block title="Qué hacer primero" wide action={open("report", "Ver el informe")}>
        <TopProblems report={info.report} />
      </Block>
      <Block title="Qué es este proyecto" wide action={open("map", "Ver el mapa")}>
        <Overview info={info} />
      </Block>
      <Block title="Tareas" action={open("tasks", "Ver las tareas")}>
        <Loaded result={tasks}>{(items) => <p>{openTasksText(items)}</p>}</Loaded>
      </Block>
      <Block title="Desde el mapa anterior" action={open("changes", "Ver los cambios")}>
        <Loaded result={maps}>{(items) => <p>{lastChanges(items, info.analysisId)}</p>}</Loaded>
      </Block>
      <Block
        title="Informe de revisión"
        action={renderReviewsLink(reviews?.ok === true && reviews.value.length > 0)}
      >
        <Loaded result={reviews}>
          {(items) => <p>{lastVersion(items, "Todavía no hay ninguno cerrado.")}</p>}
        </Loaded>
      </Block>
      <Block title="Entregas" action={deliveriesLink}>
        <Loaded result={deliveries}>
          {(items) => <p>{lastVersion(items, "Todavía no hay ninguna.")}</p>}
        </Loaded>
      </Block>
    </div>
  );
}

function Block({
  title,
  wide = false,
  action,
  children,
}: {
  title: string;
  wide?: boolean;
  action: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={`flex min-w-0 flex-col items-start gap-3 rounded-xl border border-line bg-panel p-5 text-sm ${wide ? "sm:col-span-2" : ""}`}
    >
      <h3 id={id} className="text-base font-semibold">
        {title}
      </h3>
      {children}
      <div className="mt-auto">{action}</div>
    </section>
  );
}

/** El mismo semáforo del informe, siempre con lo que no se revisó: un verde no es una garantía. */
function Status({ report, coverage }: { report: ReportData; coverage: CoverageData | undefined }) {
  const style = LIGHT_STYLES[report.light];
  const isQuiet = report.light === "green" || report.light === "gray";
  return (
    <section
      aria-label="Estado del proyecto"
      className={`flex items-start gap-4 rounded-xl border p-5 sm:col-span-2 xl:col-span-4 ${style.box}`}
    >
      <span aria-hidden="true" className={`mt-1 size-6 shrink-0 rounded-full ${style.dot}`} />
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-xl font-semibold">
          {isQuiet ? quietTitle(report) : `Encontramos ${reportText(report)}`}
        </h3>
        <p>{unanalyzedText(coverage)}</p>
        {report.outdatedNote !== undefined && <p>{report.outdatedNote}</p>}
        <p>{NOT_REVIEWED_SHORT}</p>
      </div>
    </section>
  );
}

function unanalyzedText(coverage: CoverageData | undefined): string | undefined {
  if (coverage === undefined) return "El mapa no dice qué partes se revisaron.";
  const { complete, gapCount } = coverage;
  const shallow = shallowLanguages(coverage);
  const gaps = [
    ...(gapCount === 0 ? [] : [`Sin analizar: ${plural(gapCount, "parte", "partes")}.`]),
    ...(shallow.length === 0 ? [] : [`No se analiza a fondo: ${shallow.join(", ")}.`]),
  ].join(" ");
  return complete ? gaps || undefined : `El análisis se cortó antes de terminar. ${gaps}`.trim();
}

function TopProblems({ report }: { report: ReportData }) {
  const { problemCount, improvementCount } = report;
  const top = report.problems.filter(({ level }) => level !== "improvement").slice(0, TOP_PROBLEMS);
  const rest = problemCount - top.length;
  const more = [
    ...(rest > 0 ? [plural(rest, "problema más", "problemas más")] : []),
    ...(improvementCount > 0
      ? [plural(improvementCount, "mejora recomendada", "mejoras recomendadas")]
      : []),
  ].join(" y ");
  return (
    <>
      {top.length === 0 && <p>Ningún aviso urgente ni importante con las reglas actuales.</p>}
      {top.length > 0 && (
        <ol className="flex flex-col gap-2">
          {top.map(({ key, level, title }) => (
            <li key={key} className="flex items-baseline gap-2">
              <span
                className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}
              >
                {LEVEL_LABELS[level]}
              </span>
              <span className="min-w-0 break-words">{title}</span>
            </li>
          ))}
        </ol>
      )}
      {more !== "" && <p className="text-muted">Además, {more}.</p>}
    </>
  );
}

function Overview({ info }: { info: GraphInfo }) {
  const { overview, sidebar, project } = info;
  const tech: NameList = {
    names: sidebar.stack.slice(0, TOP_TECH).map(({ name }) => name),
    total: sidebar.stack.length + sidebar.stackOmitted,
  };
  const rows: [string, string][] = [
    ["Frontend", listText(overview.frontend)],
    ["Backend", listText(overview.backend)],
    ["Base de datos", databaseText(overview)],
    ["Nube", listText(overview.cloud)],
    ["Otros servicios", listText(overview.services)],
    ["Tecnologías", listText(tech)],
  ];
  return (
    <>
      {project.description !== undefined && (
        <p className="max-w-full break-words">{project.description}</p>
      )}
      <dl className="flex w-full flex-col gap-2">
        {rows.map(([label, text]) => (
          <div key={label} className="flex flex-col sm:flex-row sm:gap-4">
            <dt className="shrink-0 text-muted sm:w-36">{label}</dt>
            <dd className="min-w-0 break-words">{text}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function listText({ names, total }: NameList): string {
  if (total === 0) return "No detectado";
  const rest = total - names.length;
  return `${names.join(", ")}${rest > 0 ? ` y ${rest} más` : ""}`;
}

function databaseText({ databases, tableCount }: OverviewData): string {
  const tables = plural(tableCount, "tabla", "tablas");
  if (databases.total === 0 && tableCount > 0) return `Detectada, sin saber cuál (${tables})`;
  return `${listText(databases)}${tableCount > 0 ? `, con ${tables}` : ""}`;
}

function openTasksText(items: readonly Task[]): string {
  const open = items.filter(isOpenTask);
  const counts = {
    open: open.length,
    high: open.filter(({ priority }) => priority === "high").length,
    review: open.filter(({ state }) => state === "review").length,
  };
  return tasksText(counts) ?? "Ninguna sin cerrar.";
}

/** Qué cambió en el mapa abierto, que puede no ser ya el último. */
function lastChanges(maps: readonly SavedMap[], openedId: string | undefined): string {
  const i = maps.findIndex(({ id }) => id === openedId);
  const map = maps[i];
  if (map?.changes) return changesText(map.changes);
  return map !== undefined && i === maps.length - 1
    ? "Es el primer mapa que se guarda."
    : "No hay un resumen de este mapa.";
}

/** La API los da del último al primero. */
function lastVersion(items: readonly { version: number; createdAt: Date }[], none: string) {
  const [last] = items;
  return last === undefined ? none : `Versión ${last.version}, del ${formatDate(last.createdAt)}.`;
}
