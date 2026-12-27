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
import { KIND_LABELS } from "../graph/summary.ts";
import { plural } from "./plural.ts";
import { LEVEL_LABELS, LEVEL_STYLES, LIGHT_STYLES } from "./report-styles.ts";
import { formatDate } from "./ui.tsx";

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
      {parts.map((part) => (
        <li key={part.id} className="break-inside-avoid break-words">
          <span className="font-medium">{part.name}</span>
          <span className="text-muted">
            {" · "}
            {[KIND_LABELS[part.kind], part.tech.join(", ")].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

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
  urgentReason,
}: {
  report: DeliveryFacts["report"];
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

function Unreviewed({ coverage }: { coverage: DeliveryFacts["coverage"] }) {
  if (coverage === undefined) return <p>El análisis no dice qué partes se revisaron.</p>;
  const { complete, languages, fileCount } = coverage;
  if (complete && languages.length === 0 && fileCount === 0) {
    return <p>El análisis leyó todo el código que encontró.</p>;
  }
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {!complete && <li>El análisis se cortó antes de terminar.</li>}
      {languages.length > 0 && (
        <li className="break-words">
          Lenguajes que no se analizan a fondo: {languages.join(", ")}.
        </li>
      )}
      {fileCount > 0 && <li>{plural(fileCount, "archivo", "archivos")} sin entender.</li>}
    </ul>
  );
}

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
  const pending = tasks.filter((task) => !isDone(task.state)).map((task) => task.title);
  const sites = texts.sites.map((site) => safeUrl(site)).filter((site) => site !== undefined);
  return (
    <article
      aria-label="Informe de entrega"
      className="flex w-full max-w-3xl flex-col gap-8 rounded-xl border border-line bg-panel p-8 print:max-w-none print:border-0 print:p-0"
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
          <Parts parts={facts.databases} />
          {facts.tableCount > 0 && <p>{plural(facts.tableCount, "tabla", "tablas")} de datos.</p>}
        </Section>
      )}
      {facts.deployment.length > 0 && (
        <Section title="Cómo se construye y se publica">
          <Names names={facts.deployment} />
        </Section>
      )}
      <Security report={facts.report} urgentReason={texts.urgentReason} />
      {facts.checks.length > 0 && (
        <Section title="Comprobaciones automáticas en GitHub">
          <Names names={facts.checks.map(({ name, state }) => `${name}: ${CHECK_TEXTS[state]}`)} />
        </Section>
      )}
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
      {(facts.repository !== undefined || facts.commitSha !== undefined) && (
        <footer className="border-t border-line pt-3 text-xs break-all text-muted">
          {[
            facts.repository && `Código: github.com/${facts.repository}`,
            facts.commitSha && `versión ${facts.commitSha.slice(0, 12)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </footer>
      )}
    </article>
  );
}
