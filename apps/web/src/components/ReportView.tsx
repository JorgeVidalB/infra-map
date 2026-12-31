/**
 * Pestaña "Informe" (tarea 6B.1, ADR-047, F7): el semáforo y los problemas para quien no programa.
 * El primero sale abierto; los demás y las mejoras, plegados. Lo que no se pudo revisar siempre se
 * lista (F5).
 *
 * El color nunca va solo: el titular y la etiqueta de cada problema dicen lo mismo en texto. Los
 * mensajes, nombres y rutas vienen de un archivo no confiable (ADR-009): se pintan como texto.
 */
import { SCRIPT_LANGUAGE } from "@infra-map/graph-schema/problems";
import {
  LOOKS_FOR_TITLE,
  NOT_REVIEWED_TITLE,
  quietDetail,
  quietTitle,
  UNANALYZED_TITLE,
} from "@infra-map/graph-schema/review";
import type { ReactNode } from "react";
import type { CoverageData } from "../graph/coverage.ts";
import type { ReportWho } from "@infra-map/graph-schema/report-cards";
import { instructions, placeText } from "../graph/instructions.ts";
import type { ReportData, ReportPlace, ReportProblem } from "../graph/report.ts";
import { CoverageGaps } from "./CoverageGaps.tsx";
import { plural } from "./plural.ts";
import { LEVEL_LABELS, LEVEL_STYLES, LIGHT_STYLES } from "./report-styles.ts";
import { CopyText } from "./ui.tsx";

interface ReportViewProps {
  report: ReportData;
  coverage?: CoverageData | undefined;
  /** Abre el mapa con el nodo del lugar seleccionado. */
  onShowPlace: (place: ReportPlace) => void;
  /** Proponer el arreglo de un problema y seguirlo (ADR-061). */
  renderFix?: RenderFix | undefined;
  /** Crear su tarea o ver la que tiene (ADR-064). */
  renderTask?: RenderTask | undefined;
}

export type RenderFix = (problem: ReportProblem) => ReactNode;
export type RenderTask = (problem: ReportProblem) => ReactNode;

const WHO_LABELS: Readonly<Record<ReportWho, string>> = {
  developer: "La persona que programa.",
  "account-owner": "La persona que programa, con quien administre la cuenta de ese servicio.",
};

/** Proponer un arreglo no es hacerlo: quien programa decide en GitHub. */
const FIX_NOTE =
  " Desde aquí se puede proponer el arreglo sin saber programar; esa persona lo revisa y lo acepta en GitHub.";

/** Ni urgentes ni importantes: puede haber mejoras. */
const isQuiet = ({ light }: ReportData) => light === "green" || light === "gray";

function headline(report: ReportData): string {
  if (isQuiet(report)) return quietTitle(report);
  const { problemCount } = report;
  return `Encontramos ${plural(problemCount, "problema", "problemas")}`;
}

function summary(report: ReportData): string {
  if (isQuiet(report)) return quietDetail(report.pending);
  const { light, problemCount, urgentCount } = report;
  if (light === "amber") {
    return problemCount === 1
      ? "No es urgente, pero conviene arreglarlo."
      : "Ninguno es urgente, pero conviene arreglarlos. Empieza por el primero.";
  }
  if (problemCount === 1) return "Es urgente: conviene arreglarlo cuanto antes.";
  return `${urgentCount === 1 ? "Uno es urgente" : `${urgentCount} son urgentes`}. Empieza por el primero.`;
}

export function ReportView({
  report,
  coverage,
  onShowPlace,
  renderFix,
  renderTask,
}: ReportViewProps) {
  const style = LIGHT_STYLES[report.light];
  const problems = report.problems.filter((problem) => problem.level !== "improvement");
  const improvements = report.problems.filter((problem) => problem.level === "improvement");
  const omitted = report.problemCount + report.improvementCount - report.problems.length;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-2">
      <section
        aria-label="Estado del proyecto"
        className={`flex items-start gap-4 rounded-xl border p-5 ${style.box}`}
      >
        <span aria-hidden="true" className={`mt-1 size-6 shrink-0 rounded-full ${style.dot}`} />
        <div className="flex flex-col gap-1">
          <h3 className="text-xl font-semibold">{headline(report)}</h3>
          <p>{summary(report)}</p>
          {report.improvementCount > 0 && (
            <p className="text-sm">
              Además,{" "}
              {plural(report.improvementCount, "mejora recomendada", "mejoras recomendadas")}.
            </p>
          )}
        </div>
        {report.outdatedNote !== undefined && (
          <p className="mt-3 text-sm text-muted">{report.outdatedNote}</p>
        )}
      </section>

      {isQuiet(report) && <Scope scope={report.scope} />}
      {problems.length > 0 && (
        <ProblemList
          title="Qué arreglar"
          problems={problems}
          openFirst
          onShowPlace={onShowPlace}
          renderFix={renderFix}
          renderTask={renderTask}
        />
      )}
      {improvements.length > 0 && (
        <ProblemList
          title="Mejoras recomendadas"
          problems={improvements}
          openFirst={false}
          onShowPlace={onShowPlace}
          renderFix={renderFix}
          renderTask={renderTask}
        />
      )}
      {omitted > 0 && <p className="text-sm text-muted">Y {omitted} más, que se ven en el mapa.</p>}
      {!isQuiet(report) && <Scope scope={report.scope} />}
      <Unanalyzed coverage={coverage} />
    </div>
  );
}

function ProblemList({
  title,
  problems,
  openFirst,
  onShowPlace,
  renderFix,
  renderTask,
}: {
  title: string;
  problems: readonly ReportProblem[];
  openFirst: boolean;
  onShowPlace: (place: ReportPlace) => void;
  renderFix: RenderFix | undefined;
  renderTask: RenderTask | undefined;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="font-semibold">{title}</h3>
      <ol className="flex flex-col gap-3">
        {problems.map((problem, i) => (
          <li key={problem.key}>
            <Problem
              problem={problem}
              open={openFirst && i === 0}
              onShowPlace={onShowPlace}
              renderFix={renderFix}
              renderTask={renderTask}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

function Problem({
  problem,
  open,
  onShowPlace,
  renderFix,
  renderTask,
}: {
  problem: ReportProblem;
  open: boolean;
  onShowPlace: (place: ReportPlace) => void;
  renderFix: RenderFix | undefined;
  renderTask: RenderTask | undefined;
}) {
  const { level, title, help, places, placeCount } = problem;
  return (
    <details open={open} className="rounded-xl border border-line bg-panel">
      <summary className="cursor-pointer rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-accent">
        <span
          className={`mr-2 inline-block rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}
        >
          {LEVEL_LABELS[level]}
        </span>
        <span className="font-medium break-words">{title}</span>
      </summary>
      <div className="flex flex-col gap-4 px-4 pb-4 text-sm">
        {help ? (
          <>
            <p>
              <strong className="font-semibold">Por qué importa: </strong>
              {help.why}
            </p>
            <div className="flex flex-col gap-1">
              <h4 className="font-semibold">Cómo se arregla</h4>
              <ol className="flex list-decimal flex-col gap-1 pl-5">
                {help.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <p>
              <strong className="font-semibold">Quién puede hacerlo: </strong>
              {WHO_LABELS[help.who]}
              {problem.fix && renderFix && FIX_NOTE}
            </p>
          </>
        ) : (
          <p className="text-muted">
            Aún no tenemos una explicación sencilla de este aviso. Enséñaselo a la persona que
            programa.
          </p>
        )}
        {renderFix?.(problem)}
        {renderTask?.(problem)}
        <CopyText
          label="Copiar para quien programa"
          target={problem.title}
          text={instructions(problem)}
        />
        <Places places={places} placeCount={placeCount} onShowPlace={onShowPlace} />
      </div>
    </details>
  );
}

function Places({
  places,
  placeCount,
  onShowPlace,
}: {
  places: readonly ReportPlace[];
  placeCount: number;
  onShowPlace: (place: ReportPlace) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="font-semibold">Dónde está ({placeCount})</h4>
      <ul className="flex flex-col gap-2">
        {places.map((place, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- lista fija: puede haber lugares idénticos
          <li key={i} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="break-words">{place.nodeName}</span>
              <span className="text-xs break-words text-muted">{place.message}</span>
              {placeText(place) !== undefined && (
                <span className="font-mono text-xs break-all text-muted">{placeText(place)}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onShowPlace(place)}
              className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs hover:border-accent hover:text-accent"
            >
              Ver en el mapa<span className="sr-only">: {place.nodeName}</span>
            </button>
          </li>
        ))}
      </ul>
      {placeCount > places.length && (
        <p className="text-xs text-muted">Y {placeCount - places.length} lugares más.</p>
      )}
    </div>
  );
}

/** Qué busca el informe y qué no: sale con cualquier luz, porque ninguna lo revisa todo (ADR-067). */
function Scope({ scope }: { scope: ReportData["scope"] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ScopeList title={LOOKS_FOR_TITLE} items={scope.looksFor} note={scope.looksForNote} />
      <ScopeList
        title={NOT_REVIEWED_TITLE}
        items={scope.notReviewed}
        note={scope.notReviewedNote}
      />
    </div>
  );
}

function ScopeList({
  title,
  items,
  note,
}: {
  title: string;
  items: readonly string[];
  note: string;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4 text-sm"
    >
      <h3 className="text-base font-semibold">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="text-muted">{note}</p>
    </section>
  );
}

/** Lenguajes sin analizar que no salen entre los huecos, como los scripts de terminal. */
function otherLanguages({ languages, gaps }: CoverageData): string[] {
  const listed = new Set(gaps.map((gap) => gap.language));
  return languages
    .filter(({ name, status }) => status === "unsupported" && !listed.has(name))
    .map(({ name, files }) =>
      name === SCRIPT_LANGUAGE
        ? plural(files, "script auxiliar (.sh)", "scripts auxiliares (.sh)")
        : `${name}: ${plural(files, "archivo", "archivos")}`,
    );
}

/** Lo que el análisis no entendió (F5). */
function Unanalyzed({ coverage }: { coverage: CoverageData | undefined }) {
  const others = coverage === undefined ? [] : otherLanguages(coverage);
  if (coverage?.complete && coverage.gapCount === 0 && others.length === 0) return undefined;
  return (
    <section aria-label={UNANALYZED_TITLE} className="flex flex-col gap-2">
      <h3 className="font-semibold">{UNANALYZED_TITLE}</h3>
      {coverage === undefined && (
        <p className="text-sm text-muted">Este archivo no dice qué partes se revisaron.</p>
      )}
      {coverage?.complete === false && (
        <p className="text-sm text-muted">
          El análisis se cortó antes de terminar: puede haber problemas que no aparecen aquí.
        </p>
      )}
      {(others.length > 0 || (coverage?.gapCount ?? 0) > 0) && (
        <p className="text-sm text-muted">En estas partes puede haber problemas sin detectar:</p>
      )}
      {coverage !== undefined && coverage.gapCount > 0 && (
        <>
          <CoverageGaps gaps={coverage.gaps} />
          {coverage.gapCount > coverage.gaps.length && (
            <p className="text-xs text-muted">
              Y {coverage.gapCount - coverage.gaps.length} partes más.
            </p>
          )}
        </>
      )}
      {others.map((text) => (
        <p key={text} className="text-sm break-words">
          {text}
        </p>
      ))}
    </section>
  );
}
