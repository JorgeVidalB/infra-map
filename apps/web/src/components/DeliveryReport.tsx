/**
 * El informe de entrega que recibe un cliente (ADR-065, C5 y C6). Se lee en pantalla y se imprime: por eso
 * nada está plegado. Los nombres y mensajes vienen del mapa, y se pintan como texto (ADR-009).
 */
import type { ReactNode } from "react";
import type { Light } from "@infra-map/graph-schema/problems";
import type { DeliveryContent, DeliveryFacts, DeliveryPart } from "../api/parse-deliveries.ts";
import type { Check, TaskState } from "../api/parse.ts";
import { reportCard } from "../graph/report-cards.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { plural } from "./plural.ts";
import { LEVEL_LABELS, LEVEL_STYLES, LIGHT_STYLES } from "./report-styles.ts";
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

function lightText(light: Light, problemCount: number, urgentCount: number): string {
  if (light === "green") return "No encontramos problemas en lo que revisamos.";
  if (light === "gray") return "No encontramos problemas, pero la revisión quedó incompleta.";
  const problems = plural(problemCount, "problema sin resolver", "problemas sin resolver");
  return urgentCount === 0
    ? `Hay ${problems}, ninguno urgente.`
    : `Hay ${problems}, ${plural(urgentCount, "urgente", "urgentes")}.`;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="break-after-avoid border-b border-line pb-1 text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Un texto propio, con sus saltos de línea. */
function Written({ text }: { text: string }) {
  return <p className="break-words whitespace-pre-wrap">{text}</p>;
}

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

function Names({ names }: { names: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {names.map((name) => (
        <li key={name} className="break-words">
          {name}
        </li>
      ))}
    </ul>
  );
}

function Security({
  report,
  failedCount,
  urgentReason,
}: {
  report: DeliveryFacts["report"];
  /** Comprobaciones de GitHub que fallan. */
  failedCount: number;
  urgentReason: string;
}) {
  const { light, problems, problemCount, urgentCount } = report;
  const style = LIGHT_STYLES[light];
  return (
    <Section title="Seguridad y problemas conocidos">
      <p className={`flex items-center gap-3 rounded-lg border p-3 ${style.box}`}>
        <span aria-hidden="true" className={`size-4 shrink-0 rounded-full ${style.dot}`} />
        {lightText(light, problemCount, urgentCount)}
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
      {problems.length > 0 && (
        <ul className="flex flex-col gap-3">
          {problems.map(({ ruleId, level, message, placeCount }) => {
            const card = reportCard(ruleId);
            return (
              <li key={`${ruleId ?? ""}\0${message}`} className="break-inside-avoid">
                <span
                  className={`mr-2 inline-block rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}
                >
                  {LEVEL_LABELS[level]}
                </span>
                <span className="font-medium break-words">{card?.title ?? message}</span>
                <span className="text-sm text-muted">
                  {" "}
                  ({plural(placeCount, "lugar", "lugares")})
                </span>
                {card && <p className="text-sm">{card.why}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** Así llama el analizador a los archivos que preparan la base de datos. */
const MIGRATIONS = "SQL (migraciones)";

function Unreviewed({ coverage }: { coverage: DeliveryFacts["coverage"] }) {
  if (coverage === undefined) return <p>El análisis no dice qué partes se revisaron.</p>;
  const { complete, languages, fileCount } = coverage;
  if (complete && languages.length === 0 && fileCount === 0) {
    return <p>El análisis leyó todo el código que encontró.</p>;
  }
  const otherCount = languages.filter((language) => language !== MIGRATIONS).length;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {!complete && <li>El análisis se cortó antes de terminar.</li>}
      {languages.includes(MIGRATIONS) && (
        <li>No revisamos a fondo los archivos que preparan la base de datos.</li>
      )}
      {otherCount > 0 && (
        <li>
          No revisamos a fondo {plural(otherCount, "lenguaje", "lenguajes")} de programación. Está
          en el anexo técnico.
        </li>
      )}
      {fileCount > 0 && (
        <li>{plural(fileCount, "archivo", "archivos")} que no pudimos entender.</li>
      )}
    </ul>
  );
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
  content: { projectName, facts, texts, tasks },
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
              ? `Los datos se guardan en ${LIST.format(facts.databases.map(({ name }) => name))}.`
              : "Los datos se guardan en una base de datos."}
          </p>
        </Section>
      )}
      <Security
        report={facts.report}
        failedCount={facts.checks.filter((check) => check.state === "failed").length}
        urgentReason={texts.urgentReason}
      />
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
      <Section title="Qué no se pudo revisar">
        <Unreviewed coverage={facts.coverage} />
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
