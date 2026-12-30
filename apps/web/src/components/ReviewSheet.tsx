/**
 * El informe de revisión que recibe un cliente (ADR-068). Se lee en pantalla y se imprime como el de entrega: nada
 * plegado, y ningún hallazgo partido entre dos hojas. Los nombres y las rutas vienen del mapa: se pintan como texto.
 */
import {
  LOOKS_FOR_TITLE,
  NOT_REVIEWED_TITLE,
  UNANALYZED_TITLE,
} from "@infra-map/graph-schema/review";
import {
  EFFORTS,
  type ReportedFinding,
  type ReviewPlace,
  type ReviewReport,
} from "@infra-map/graph-schema/review-report";
import type { ReactNode } from "react";
import { Names, Section, Written } from "./delivery-section.tsx";
import {
  EFFORT_LABELS,
  EFFORT_NOTES,
  LIGHT_STYLES,
  PRIORITY_LABELS,
  PRIORITY_STYLES,
  RISK_LABELS,
  RISK_STYLES,
} from "./report-styles.ts";
import { formatDate } from "./ui.tsx";

export function Tag({ style, children }: { style: string; children: ReactNode }) {
  return (
    <span
      className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${style}`}
    >
      {children}
    </span>
  );
}

export const placeText = ({ repo, path, line }: ReviewPlace) =>
  `${repo === undefined ? "" : `${repo}: `}${path}${line === undefined ? "" : `:${line}`}`;

/** Solo falta en la vista previa. */
const effortText = ({ effort }: ReportedFinding) =>
  effort === null ? "Sin estimar" : EFFORT_LABELS[effort];

const EFFORT_HELP = `Esfuerzo: ${EFFORTS.map(
  (effort) => `${EFFORT_LABELS[effort].toLowerCase()}, ${EFFORT_NOTES[effort]}`,
).join("; ")}.`;

const CELL = "border-b border-line py-2 pr-3 align-top";

function Summary({ findings }: { findings: readonly ReportedFinding[] }) {
  return (
    <>
      <table className="w-full border-collapse text-left text-sm">
        <thead className="text-muted">
          <tr>
            {["N.º", "Hallazgo", "Riesgo", "Esfuerzo", "Prioridad"].map((title) => (
              <th key={title} scope="col" className={`${CELL} font-medium`}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {findings.map((finding, index) => (
            <tr key={finding.id} className="break-inside-avoid">
              <td className={CELL}>{index + 1}</td>
              <td className={`${CELL} wrap-anywhere`}>{finding.title || "Sin título"}</td>
              <td className={CELL}>
                <Tag style={RISK_STYLES[finding.risk]}>{RISK_LABELS[finding.risk]}</Tag>
              </td>
              <td className={CELL}>{effortText(finding)}</td>
              <td className={CELL}>
                <Tag style={PRIORITY_STYLES[finding.priority]}>
                  {PRIORITY_LABELS[finding.priority]}
                </Tag>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-muted">{EFFORT_HELP}</p>
    </>
  );
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-muted">{title}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function Evidence({ finding: { places, placeCount, evidence } }: { finding: ReportedFinding }) {
  const more = placeCount - places.length;
  return (
    <div className="flex flex-col gap-1">
      {places.length > 0 && (
        <ul className="font-mono text-xs leading-5">
          {places.map((place) => (
            <li key={placeText(place)} className="break-all">
              {placeText(place)}
            </li>
          ))}
        </ul>
      )}
      {more > 0 && (
        <p>
          Y {more} {more === 1 ? "lugar" : "lugares"} más.
        </p>
      )}
      {evidence !== "" && <Written text={evidence} />}
      {placeCount === 0 && evidence === "" && <p>El mapa no dice en qué archivo.</p>}
    </div>
  );
}

function Detail({ finding, number }: { finding: ReportedFinding; number: number }) {
  return (
    <li className="flex break-inside-avoid flex-col gap-2 rounded-lg border border-line p-4">
      <h4 className="font-semibold wrap-anywhere">
        {number}. {finding.title || "Sin título"}
      </h4>
      <dl className="flex flex-col gap-1.5 text-sm">
        <Row title="Riesgo">
          <strong>{RISK_LABELS[finding.risk]}.</strong>
          <Written text={finding.why} />
        </Row>
        <Row title="Evidencia">
          <Evidence finding={finding} />
        </Row>
        <Row title="Qué hacer">
          <Written text={finding.todo} />
        </Row>
        <Row title="Esfuerzo">{effortText(finding)}</Row>
        <Row title="Prioridad">{PRIORITY_LABELS[finding.priority]}</Row>
        <Row title="Cómo se vio">{finding.manual ? "Revisión manual" : "Infra Map"}</Row>
      </dl>
    </li>
  );
}

/** Pares de un nombre y su explicación. */
function Pairs({ items }: { items: readonly { name: string; text: string }[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {items.map(({ name, text }) => (
        <li key={JSON.stringify([name, text])} className="break-inside-avoid wrap-anywhere">
          <span className="font-medium">{name}:</span>{" "}
          <span className="whitespace-pre-wrap">{text}</span>
        </li>
      ))}
    </ul>
  );
}

function Technical({ report: { repository, commitSha, languages } }: { report: ReviewReport }) {
  const items = [
    ...(repository === null ? [] : [{ name: "Repositorio", text: `github.com/${repository}` }]),
    ...(commitSha === null
      ? []
      : [{ name: "Referencia del código", text: commitSha.slice(0, 12) }]),
    ...(languages.length === 0
      ? []
      : [{ name: "Lenguajes que no se analizan a fondo", text: languages.join(", ") }]),
  ];
  if (items.length === 0) return null;
  return (
    <Section title="Anexo técnico" whole>
      <Pairs items={items} />
    </Section>
  );
}

export function ReviewSheet({
  content,
  version,
  createdAt,
  author,
}: {
  content: ReviewReport;
  /** Sin número ni fecha mientras se prepara. */
  version?: number | undefined;
  createdAt?: Date | undefined;
  author?: string | undefined;
}) {
  const { findings, discarded, checked, omittedCount } = content;
  const style = LIGHT_STYLES[content.light];
  return (
    <article
      aria-label="Informe de revisión"
      className="delivery-sheet flex w-full max-w-3xl flex-col gap-8 rounded-xl border border-line bg-panel p-8 print:max-w-none print:border-0"
    >
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">Informe de revisión</p>
        <h2 className="text-2xl font-semibold wrap-anywhere">{content.projectName}</h2>
        <p className="text-sm text-muted">
          {[
            version === undefined ? "Borrador" : `Versión ${version}`,
            createdAt && formatDate(createdAt),
            author,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="mt-3 rounded-lg bg-sunken p-3 text-sm">
          Este informe describe el código del {formatDate(new Date(content.analyzedAt))}. No
          garantiza que no haya otros problemas.
        </p>
      </header>
      <Section title="Conclusión" whole>
        <p className={`flex items-center gap-3 rounded-lg border p-3 ${style.box}`}>
          <span aria-hidden="true" className={`size-4 shrink-0 rounded-full ${style.dot}`} />
          {content.summary}
        </p>
        {content.conclusion !== "" && <Written text={content.conclusion} />}
      </Section>
      {(findings.length > 0 || omittedCount > 0) && (
        <Section title="Hallazgos, por orden de prioridad">
          {findings.length > 0 && <Summary findings={findings} />}
          {omittedCount > 0 && (
            <p>
              {omittedCount === 1
                ? "Hay 1 aviso más de Infra Map que no se revisó."
                : `Hay ${omittedCount} avisos más de Infra Map que no se revisaron.`}
            </p>
          )}
        </Section>
      )}
      {findings.length > 0 && (
        <Section title="Detalle de cada hallazgo">
          <ol className="flex flex-col gap-3">
            {findings.map((finding, index) => (
              <Detail key={finding.id} finding={finding} number={index + 1} />
            ))}
          </ol>
        </Section>
      )}
      <Section title={LOOKS_FOR_TITLE} whole>
        <Names names={content.looksFor} />
        <p className="text-sm text-muted">{content.looksForNote}</p>
      </Section>
      {checked.length > 0 && (
        <Section title="Qué se revisó a mano">
          <Pairs items={checked.map(({ topic, how }) => ({ name: topic, text: how }))} />
        </Section>
      )}
      <Section title={NOT_REVIEWED_TITLE} whole>
        <Names names={content.notReviewed} />
        <p className="text-sm text-muted">
          {content.notReviewed.length === 0
            ? "Puede haber cosas que no se revisaron y no salen aquí."
            : content.notReviewedNote}
        </p>
      </Section>
      <Section title={UNANALYZED_TITLE} whole>
        {content.unanalyzed.length === 0 ? (
          <p>El análisis leyó todo el código que encontró.</p>
        ) : (
          <Names names={content.unanalyzed} />
        )}
      </Section>
      {discarded.length > 0 && (
        <Section title="Avisos descartados">
          <p className="text-sm text-muted">
            Infra Map los dio y, al revisarlos, no eran un problema.
          </p>
          <Pairs items={discarded.map(({ title, reason }) => ({ name: title, text: reason }))} />
        </Section>
      )}
      <Technical report={content} />
    </article>
  );
}
