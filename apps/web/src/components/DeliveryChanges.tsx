/** Qué cambió desde otra entrega, para el cliente (ADR-065, E1–E8). Lo calcula la API. */
import type { DeliveryChanges, PartChanges } from "../api/parse-deliveries.ts";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { Section } from "./delivery-section.tsx";
import { plural } from "./plural.ts";
import { formatDate } from "./ui.tsx";

interface Group {
  title: string;
  items: string[];
}

function partGroups(
  { added, removed, renamed }: PartChanges,
  titles: { added: string; removed: string; renamed: string },
): Group[] {
  return [
    { title: titles.added, items: added },
    { title: titles.removed, items: removed },
    { title: titles.renamed, items: renamed.map(({ from, to }) => `${to} (antes, ${from})`) },
  ];
}

type ProblemName = DeliveryChanges["problems"]["added"][number];

const problemTitle = ({ ruleId, message, title }: ProblemName) =>
  title ?? reportCard(ruleId)?.title ?? message;

function mapGroups({ parts, services, databases, problems }: DeliveryChanges): Group[] {
  return [
    ...partGroups(parts, {
      added: "Partes nuevas",
      removed: "Partes que ya no están",
      renamed: "Partes que cambiaron de nombre",
    }),
    ...partGroups(services, {
      added: "Servicios de terceros nuevos",
      removed: "Servicios de terceros que ya no usa",
      renamed: "Servicios que cambiaron de nombre",
    }),
    ...partGroups(databases, {
      added: "Bases de datos que no salían en esa versión",
      removed: "Bases de datos que ya no usa",
      renamed: "Bases de datos que cambiaron de nombre",
    }),
    { title: "Problemas nuevos", items: problems.added.map(problemTitle) },
    { title: "Problemas que ya no aparecen", items: problems.gone.map(problemTitle) },
    { title: "Avisos descartados al revisar", items: problems.discarded.map(problemTitle) },
    {
      title: "Problemas que siguen, en más o menos lugares",
      items: problems.moved.map(
        (problem) =>
          `${problemTitle(problem)}: de ${problem.from} a ${plural(problem.to, "lugar", "lugares")}`,
      ),
    },
  ].filter((group) => group.items.length > 0);
}

export function ChangesSection({
  changes,
  done,
}: {
  changes: DeliveryChanges;
  /** Los títulos de las tareas hechas que salen en este informe. */
  done: readonly string[];
}) {
  const { version, createdAt, doneBefore, sameAnalyzer, complete } = changes;
  const before = new Set(doneBefore);
  const finished = done.filter((title) => !before.has(title));
  const fromMap = mapGroups(changes);
  const groups = [
    ...(finished.length > 0 ? [{ title: "Trabajo terminado", items: finished }] : []),
    ...fromMap,
  ];
  return (
    <Section title={`Qué cambió desde la versión ${version} (${formatDate(createdAt)})`}>
      {groups.length === 0 && <p>No vemos cambios desde esa versión.</p>}
      {groups.map(({ title, items }) => (
        <div key={title}>
          <h4 className="break-after-avoid font-semibold">{title}</h4>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {[...new Set(items)].map((item) => (
              <li key={item} className="break-words">
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!complete && (
        <p className="text-sm text-muted">
          Una de las dos revisiones no abarcó todo el proyecto: puede faltar algún cambio, o salir
          como cambio algo que no lo es.
        </p>
      )}
      {sameAnalyzer !== true && fromMap.length > 0 && (
        <p className="text-sm text-muted">
          Alguna diferencia puede deberse a mejoras de la herramienta de análisis y no a cambios en
          el proyecto.
        </p>
      )}
    </Section>
  );
}
