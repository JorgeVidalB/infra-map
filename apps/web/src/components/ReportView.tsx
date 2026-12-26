/**
 * Pestaña "Informe" (tarea 6B.1, ADR-047, F7): el semáforo y los problemas para quien no programa.
 * El primero sale abierto; los demás y las mejoras, plegados. Lo que no se pudo revisar siempre se
 * lista (F5).
 *
 * El color nunca va solo: el titular y la etiqueta de cada problema dicen lo mismo en texto. Los
 * mensajes, nombres y rutas vienen de un archivo no confiable (ADR-009): se pintan como texto.
 */
import type { ReactNode } from "react";
import type { CoverageData } from "../graph/coverage.ts";
import type { ReportLevel, ReportWho } from "../graph/report-cards.ts";
import { instructions, placeText } from "../graph/instructions.ts";
import type { ReportData, ReportLight, ReportPlace, ReportProblem } from "../graph/report.ts";
import { CoverageGaps } from "./CoverageGaps.tsx";
import { plural } from "./plural.ts";
import { SMALL, useCopy } from "./ui.tsx";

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

const LIGHT_STYLES: Readonly<Record<ReportLight, { box: string; dot: string }>> = {
  red: { box: "border-err/40 bg-err-soft", dot: "bg-err" },
  amber: { box: "border-warn/40 bg-warn-soft", dot: "bg-warn" },
  green: { box: "border-ok/40 bg-ok-soft", dot: "bg-ok" },
  gray: { box: "border-line bg-sunken", dot: "bg-muted" },
};

const LEVEL_LABELS: Readonly<Record<ReportLevel, string>> = {
  urgent: "Urgente",
  important: "Importante",
  improvement: "Mejora",
};

const LEVEL_STYLES: Readonly<Record<ReportLevel, string>> = {
  urgent: "bg-err-soft text-err",
  important: "bg-warn-soft text-warn",
  improvement: "bg-sunken text-muted",
};

const WHO_LABELS: Readonly<Record<ReportWho, string>> = {
  developer: "La persona que programa.",
  "account-owner": "La persona que programa, con quien administre la cuenta de ese servicio.",
};

/** Proponer un arreglo no es hacerlo: quien programa decide en GitHub. */
const FIX_NOTE =
  " Desde aquí se puede proponer el arreglo sin saber programar; esa persona lo revisa y lo acepta en GitHub.";

function headline({ light, problemCount }: ReportData): string {
  if (light === "green") return "No encontramos problemas en lo que revisamos";
  if (light === "gray") return "No podemos asegurar que todo esté bien";
  return `Tienes ${plural(problemCount, "problema", "problemas")}`;
}

function summary({ light, problemCount, urgentCount }: ReportData, hasCoverage: boolean): string {
  if (light === "green") {
    return "No es una garantía de que sea seguro: solo revisamos lo que se puede leer en el código.";
  }
  if (light === "gray") {
    return hasCoverage
      ? "No encontramos problemas, pero el análisis quedó incompleto."
      : "No encontramos problemas, pero el archivo no dice qué partes se revisaron.";
  }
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
          <p>{summary(report, coverage !== undefined)}</p>
          {report.improvementCount > 0 && (
            <p className="text-sm">
              Además,{" "}
              {plural(report.improvementCount, "mejora recomendada", "mejoras recomendadas")}.
            </p>
          )}
        </div>
      </section>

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
      <Unreviewed coverage={coverage} />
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
        <CopyInstructions problem={problem} />
        <Places places={places} placeCount={placeCount} onShowPlace={onShowPlace} />
      </div>
    </details>
  );
}

/** El problema como texto, para mandárselo a quien programa (ADR-061, A9). */
function CopyInstructions({ problem }: { problem: ReportProblem }) {
  const text = instructions(problem);
  const { state, copy } = useCopy(text);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={`${SMALL} self-start`}
        aria-label={`Copiar para quien programa: ${problem.title}`}
        onClick={() => void copy()}
      >
        Copiar para quien programa
      </button>
      <span role="status" className="text-xs text-muted empty:hidden">
        {state === "copied" && "Copiado: pégalo en un mensaje o en una tarea."}
        {state === "failed" && "El navegador no deja copiar. Selecciona el texto y cópialo tú:"}
      </span>
      {state === "failed" && (
        <pre className="max-h-60 overflow-y-auto rounded-md bg-sunken p-3 text-xs break-words whitespace-pre-wrap select-all">
          {text}
        </pre>
      )}
    </div>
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

/** Lo que el análisis no entendió (F5). Sin cobertura, el semáforo o esta nota lo dicen. */
function Unreviewed({ coverage }: { coverage: CoverageData | undefined }) {
  if (coverage !== undefined && coverage.complete && coverage.gapCount === 0) return undefined;
  return (
    <section aria-label="Lo que no pudimos revisar" className="flex flex-col gap-2">
      <h3 className="font-semibold">Lo que no pudimos revisar</h3>
      {coverage === undefined && (
        <p className="text-sm text-muted">Este archivo no dice qué partes se revisaron.</p>
      )}
      {coverage?.complete === false && (
        <p className="text-sm text-muted">
          El análisis se cortó antes de terminar: puede haber problemas que no aparecen aquí.
        </p>
      )}
      {coverage !== undefined && coverage.gapCount > 0 && (
        <>
          <p className="text-sm text-muted">En estas partes puede haber problemas sin detectar:</p>
          <CoverageGaps gaps={coverage.gaps} />
          {coverage.gapCount > coverage.gaps.length && (
            <p className="text-xs text-muted">
              Y {coverage.gapCount - coverage.gaps.length} partes más.
            </p>
          )}
        </>
      )}
    </section>
  );
}
