/**
 * El informe de entrega que recibe un cliente (ADR-065, C5 y C6). Se lee en pantalla y se imprime: por eso
 * nada está plegado. Los nombres y mensajes vienen del mapa, y se pintan como texto (ADR-009).
 */
import type {
  DeliveryContent,
  DeliveryFacts,
  DeliveryLastReview,
  DeliveryPart,
  DeliveryProblem,
} from "../api/parse-deliveries.ts";
import type { Check, TaskState } from "../api/parse.ts";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import {
  deliveryReview,
  LOOKS_FOR_TITLE,
  NOT_REVIEWED_TITLE,
  UNANALYZED_TITLE,
  type DeliveryReview,
} from "@infra-map/graph-schema/review";
import { safeUrl } from "../graph/safe-url.ts";
import { ChangesSection } from "./DeliveryChanges.tsx";
import { Names, Pairs, Section, Written } from "./delivery-section.tsx";
import { plural } from "./plural.ts";
import {
  LEVEL_LABELS,
  LEVEL_STYLES,
  LIGHT_STYLES,
  RISK_LABELS,
  RISK_STYLES,
} from "./report-styles.ts";
import { formatDate } from "./ui.tsx";

/** Para qué sirve una parte, si nadie lo escribió en el mapa. */
const PURPOSES: Partial<Record<DeliveryPart["kind"], string>> = {
  frontend: "La parte que se ve y se usa en la pantalla.",
  backend: "El programa que trabaja por detrás.",
  module: "Código de apoyo.",
  cloud: "Un servicio en la nube.",
};

const CHECK_TEXTS: Record<Check["state"], string> = {
  ok: "Bien",
  failed: "Falló",
  running: "En marcha",
  stopped: "Detenida",
};

function Parts({ parts }: { parts: readonly DeliveryPart[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {parts.map(({ id, name, kind, description = PURPOSES[kind] }) => (
        <li key={id} className="break-inside-avoid break-words">
          <span className="font-medium">{name}</span>
          {description && <span className="block text-sm">{description}</span>}
        </li>
      ))}
    </ul>
  );
}

const LIST = new Intl.ListFormat("es", { type: "conjunction" });

function Problems({ problems }: { problems: readonly DeliveryProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <ul className="flex flex-col gap-3">
      {problems.map(({ ruleId, level, message, placeCount, ...saved }) => {
        const card = reportCard(ruleId);
        const why = saved.why ?? card?.why;
        return (
          <li key={`${ruleId ?? ""}\0${message}`} className="break-inside-avoid">
            <span
              className={`mr-2 inline-block rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}
            >
              {LEVEL_LABELS[level]}
            </span>
            <span className="font-medium break-words">{saved.title ?? card?.title ?? message}</span>
            {placeCount > 0 && (
              <span className="text-sm text-muted">
                {" "}
                ({plural(placeCount, "lugar", "lugares")})
              </span>
            )}
            {why && <p className="text-sm break-words whitespace-pre-wrap">{why}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** El total sale siempre: una lista muy larga se recorta. */
function ProblemGroup({
  title,
  total,
  problems,
}: {
  title: string;
  total: number;
  problems: readonly DeliveryProblem[];
}) {
  if (total === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      <h4 className="break-after-avoid font-semibold">
        {title} ({total})
      </h4>
      <Problems problems={problems} />
      {total > problems.length && (
        <p className="text-sm text-muted">Y {total - problems.length} más.</p>
      )}
    </div>
  );
}

function ReviewNote({
  review: { version, createdAt, discardedCount },
}: {
  review: DeliveryLastReview;
}) {
  return (
    <p className="text-sm text-muted">
      Incluye lo que encontró la última revisión: versión {version} ({formatDate(createdAt)}).
      {discardedCount > 0 &&
        ` ${plural(discardedCount, "aviso se descartó", "avisos se descartaron")} en ella como ${discardedCount === 1 ? "falso" : "falsos"}.`}
    </p>
  );
}

function Security({
  report,
  summary,
  failedCount,
  urgentReason,
  lastReview,
}: {
  report: DeliveryFacts["report"];
  /** La frase que va junto a la luz. */
  summary: string;
  /** Comprobaciones de GitHub que fallan. */
  failedCount: number;
  urgentReason: string;
  /** Solo si sus hallazgos están en la lista. */
  lastReview: DeliveryLastReview | undefined;
}) {
  const { light, problems, problemCount, improvementCount } = report;
  const style = LIGHT_STYLES[light];
  return (
    <Section title="Seguridad y problemas conocidos">
      <p className={`flex items-center gap-3 rounded-lg border p-3 ${style.box}`}>
        <span aria-hidden="true" className={`size-4 shrink-0 rounded-full ${style.dot}`} />
        {summary}
      </p>
      {failedCount > 0 && (
        <p>
          {failedCount === 1
            ? "Falla una comprobación automática del código."
            : `Fallan ${failedCount} comprobaciones automáticas del código.`}{" "}
          El detalle está en el anexo técnico.
        </p>
      )}
      {urgentReason !== "" && (
        <div>
          <h4 className="font-semibold">Por qué se entrega con algo urgente</h4>
          <Written text={urgentReason} />
        </div>
      )}
      {improvementCount === undefined ? (
        <Problems problems={problems} />
      ) : (
        <>
          <ProblemGroup
            title="Problemas"
            total={problemCount}
            problems={problems.filter(({ level }) => level !== "improvement")}
          />
          <ProblemGroup
            title="Mejoras recomendadas"
            total={improvementCount}
            problems={problems.filter(({ level }) => level === "improvement")}
          />
        </>
      )}
      {lastReview && <ReviewNote review={lastReview} />}
    </Section>
  );
}

/** Las entregas de antes de tener una sola lista: los hallazgos de la revisión iban aparte. */
function LastReview({
  review: { version, createdAt, openCount, findings },
}: {
  review: DeliveryLastReview;
}) {
  const inMap = openCount - findings.length;
  return (
    <Section title={`Última revisión: versión ${version} (${formatDate(createdAt)})`}>
      <p>
        {openCount === 0
          ? "No quedan hallazgos sin resolver de esa revisión."
          : `Quedan ${plural(openCount, "hallazgo", "hallazgos")} sin resolver de esa revisión.`}
        {inMap > 0 &&
          findings.length > 0 &&
          ` ${inMap} ya ${inMap === 1 ? "está" : "están"} en la lista anterior.`}
        {inMap > 0 && findings.length === 0 && " Están en la lista anterior."}
      </p>
      {findings.length > 0 && (
        <ul className="flex flex-col gap-3">
          {findings.map(({ title, risk, why }) => (
            <li key={JSON.stringify([title, risk, why])} className="break-inside-avoid">
              <span
                className={`mr-2 inline-block rounded-md px-2 py-0.5 text-xs font-medium ${RISK_STYLES[risk]}`}
              >
                {RISK_LABELS[risk]}
              </span>
              <span className="font-medium break-words">{title}</span>
              <p className="text-sm break-words whitespace-pre-wrap">{why}</p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Las entregas de antes de guardar sus textos llevan los de ahora. */
function reviewOf({ review, report, coverage }: DeliveryFacts): DeliveryReview {
  const improvementCount = report.problems.filter(({ level }) => level === "improvement").length;
  return review ?? deliveryReview({ ...report, improvementCount, coverage });
}

/** Lo que solo le sirve a quien programe: al final y aparte. */
function Technical({ facts }: { facts: DeliveryFacts }) {
  const { repository, commitSha, tableCount, coverage } = facts;
  const technologies = [...facts.parts, ...facts.services, ...facts.databases]
    .filter((part) => part.tech.length > 0)
    .map((part) => ({ id: part.id, text: `${part.name}: ${part.tech.join(", ")}` }));
  const groups = [
    { title: "Tecnología de cada parte", items: technologies },
    {
      title: "Cómo se construye y se publica",
      items: facts.deployment.map((text) => ({ id: text, text })),
    },
    {
      title: "Comprobaciones automáticas en GitHub",
      items: facts.checks.map(({ name, state }) => ({
        id: name,
        text: `${name}: ${CHECK_TEXTS[state]}`,
      })),
    },
    {
      title: "Datos",
      items:
        tableCount === 0 ? [] : [{ id: "tables", text: plural(tableCount, "tabla", "tablas") }],
    },
    {
      title: "Lenguajes que no se analizan a fondo",
      items: (coverage?.languages ?? []).map((text) => ({ id: text, text })),
    },
    {
      title: "Código",
      items: [
        ...(repository === undefined
          ? []
          : [{ id: "repository", text: `Repositorio: github.com/${repository}` }]),
        ...(commitSha === undefined
          ? []
          : [{ id: "commit", text: `Referencia del código: ${commitSha.slice(0, 12)}` }]),
      ],
    },
  ].filter((group) => group.items.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="break-before-page">
      <Section title="Anexo técnico">
        <p className="text-sm text-muted">Para la persona que siga programando el proyecto.</p>
        {groups.map(({ title, items }) => (
          <div key={title} className="text-sm">
            <h4 className="break-after-avoid font-semibold">{title}</h4>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {items.map(({ id, text }) => (
                <li key={id} className="break-words">
                  {text}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>
    </div>
  );
}

/** Lo que falta de una tarea que no está hecha. */
const PENDING_NOTES: Partial<Record<TaskState, string>> = {
  doing: " (en curso)",
  review: " (hecho, falta comprobarlo)",
};

const isDone = (state: TaskState) => state === "done";

export function DeliveryReport({
  content: { projectName, facts, texts, tasks, changes },
  version,
  createdAt,
  author,
}: {
  content: DeliveryContent;
  /** Sin número ni fecha mientras se prepara. */
  version?: number | undefined;
  createdAt?: Date | undefined;
  author?: string | undefined;
}) {
  const review = reviewOf(facts);
  const hasOneList = facts.report.improvementCount !== undefined;
  const checked = facts.lastReview?.checked ?? [];
  const done = tasks.filter((task) => isDone(task.state)).map((task) => task.title);
  const pending = tasks
    .filter((task) => !isDone(task.state))
    .map((task) => `${task.title}${PENDING_NOTES[task.state] ?? ""}`);
  const sites = texts.sites.map((site) => safeUrl(site)).filter((site) => site !== undefined);
  return (
    <article
      aria-label="Informe de entrega"
      className="delivery-sheet flex w-full max-w-3xl flex-col gap-8 rounded-xl border border-line bg-panel p-8 print:max-w-none print:border-0"
    >
      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted">Informe de entrega</p>
        <h2 className="text-2xl font-semibold break-words">{projectName}</h2>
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
          Este informe describe lo que se ve en el código del {formatDate(facts.analyzedAt)}. No es
          una auditoría de seguridad ni comprueba si la web está funcionando.
        </p>
      </header>

      {texts.intro !== "" && (
        <Section title="Qué se entrega">
          <Written text={texts.intro} />
        </Section>
      )}
      {changes && <ChangesSection changes={changes} done={done} />}
      {sites.length > 0 && (
        <Section title="Direcciones">
          <ul className="flex flex-col gap-1">
            {sites.map((site) => (
              <li key={site}>
                <a
                  href={site}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-accent underline"
                >
                  {site}
                </a>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {facts.parts.length > 0 && (
        <Section title="Qué partes tiene">
          <Parts parts={facts.parts} />
          {facts.partCount > facts.parts.length && (
            <p className="text-sm text-muted">Y {facts.partCount - facts.parts.length} más.</p>
          )}
        </Section>
      )}
      {facts.services.length > 0 && (
        <Section title="Servicios de terceros que usa">
          <Parts parts={facts.services} />
        </Section>
      )}
      {(facts.databases.length > 0 || facts.tableCount > 0) && (
        <Section title="Dónde guarda los datos">
          <p>
            {facts.databases.length > 0
              ? `Los datos se guardan en ${LIST.format(facts.storedIn ?? facts.databases.map(({ name }) => name))}.`
              : "Los datos se guardan en una base de datos."}
          </p>
        </Section>
      )}
      <Security
        report={facts.report}
        summary={review.summary}
        failedCount={facts.checks.filter((check) => check.state === "failed").length}
        urgentReason={texts.urgentReason}
        lastReview={hasOneList ? facts.lastReview : undefined}
      />
      {facts.lastReview && !hasOneList && <LastReview review={facts.lastReview} />}
      {done.length > 0 && (
        <Section title="Trabajo hecho">
          <Names names={done} />
        </Section>
      )}
      {pending.length > 0 && (
        <Section title="Trabajo pendiente">
          <Names names={pending} />
        </Section>
      )}
      <Section title={LOOKS_FOR_TITLE} whole>
        <Names names={review.looksFor} />
        <p className="text-sm text-muted">{review.looksForNote}</p>
      </Section>
      {checked.length > 0 && (
        <Section title="Qué se revisó a mano">
          <Pairs items={checked.map(({ topic, how }) => ({ name: topic, text: how }))} />
        </Section>
      )}
      <Section title={NOT_REVIEWED_TITLE} whole>
        <Names names={review.notReviewed} />
        <p className="text-sm text-muted">{review.notReviewedNote}</p>
      </Section>
      <Section title={UNANALYZED_TITLE} whole>
        {review.unanalyzed.length === 0 ? (
          <p>El análisis leyó todo el código que encontró.</p>
        ) : (
          <Names names={review.unanalyzed} />
        )}
      </Section>
      {texts.support !== "" && (
        <Section title="Soporte">
          <Written text={texts.support} />
        </Section>
      )}
      {texts.warranty !== "" && (
        <Section title="Garantía">
          <Written text={texts.warranty} />
        </Section>
      )}
      <Technical facts={facts} />
    </article>
  );
}
