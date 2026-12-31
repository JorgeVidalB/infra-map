/**
 * Barra lateral (tarea 4.5, ADR-025), como la del mock: proyecto, repositorios y stack detectado.
 *
 * - Solo el proyecto abierto: la lista de proyectos llega con la API (fase 6) (B1).
 * - Repos de `analysis.sources`; el enlace pasa por `safeUrl` (B2, ADR-009).
 * - Stack agregado por el worker; se ven `STACK_PREVIEW` etiquetas y "+N" despliega el resto (B3).
 * - Solo lectura: filtrar por tecnología es cosa de las lentes (5.4) (B6).
 * - Desde `lg` es una columna fija; en pantallas estrechas, un botón la pliega (B5).
 * - Cobertura (tarea 6A.1, ADR-038, K6): lenguajes y partes que no se entendieron, si el grafo
 *   la trae. Se ven `GAPS_PREVIEW` huecos y "+N" despliega el resto.
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import { useId, useState, type ReactNode } from "react";
import { shallowLanguages, type CoverageData } from "../graph/coverage.ts";
import type { SidebarRepo, StackEntry } from "../graph/sidebar.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { KIND_LABELS } from "../graph/summary.ts";
import type { GraphInfo } from "../worker/protocol.ts";
import { CoverageGaps } from "./CoverageGaps.tsx";
import { plural } from "./plural.ts";

/** Etiquetas del stack visibles antes de pulsar "+N". */
export const STACK_PREVIEW = 24;

/** Huecos de cobertura visibles antes de pulsar "+N". */
export const GAPS_PREVIEW = 8;

const STATUS_TEXT = {
  analyzed: "analizado",
  "manifest-only": "solo manifiestos",
  unsupported: "sin soporte",
} as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium tracking-wider text-muted uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Repo({ repo }: { repo: SidebarRepo }) {
  const url = safeUrl(repo.url);
  const version = [repo.ref, repo.commit].filter(Boolean).join(" @ ");
  return (
    <li className="flex flex-col gap-0.5">
      <span className="font-mono text-sm break-all">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent underline-offset-2 hover:underline"
          >
            {repo.name}
          </a>
        ) : (
          repo.name
        )}
      </span>
      <span className="text-xs break-all text-muted">
        {[version, plural(repo.nodeCount, "nodo", "nodos")].filter(Boolean).join(" · ")}
      </span>
    </li>
  );
}

function Chip({ entry }: { entry: StackEntry }) {
  return (
    <li
      title={`Usada en ${plural(entry.nodeCount, "nodo", "nodos")}`}
      className="rounded-md bg-sunken px-2 py-0.5 font-mono text-xs break-all"
    >
      {entry.version === undefined ? entry.name : `${entry.name} ${entry.version}`}
    </li>
  );
}

function Stack({ stack, omitted }: { stack: readonly StackEntry[]; omitted: number }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const total = stack.length + omitted;
  const shown = expanded ? stack : stack.slice(0, STACK_PREVIEW);
  const rest = stack.length - shown.length;
  return (
    <Section title={`Stack detectado · ${total}`}>
      {total === 0 ? (
        <p className="text-sm text-muted">Sin tecnologías detectadas.</p>
      ) : (
        <ul id={listId} className="flex flex-wrap gap-1.5">
          {shown.map((entry) => (
            <Chip key={entry.name.toLowerCase()} entry={entry} />
          ))}
          {rest > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={false}
                aria-controls={listId}
                aria-label={`Ver ${rest} tecnologías más`}
                onClick={() => setExpanded(true)}
                className="rounded-md border border-dashed border-line px-2 py-0.5 font-mono text-xs text-muted hover:border-accent hover:text-accent"
              >
                +{rest}
              </button>
            </li>
          )}
        </ul>
      )}
      {expanded && omitted > 0 && (
        <p className="text-xs text-muted">Y {omitted} más que no se muestran.</p>
      )}
    </Section>
  );
}

function Coverage({ coverage }: { coverage: CoverageData }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const shown = expanded ? coverage.gaps : coverage.gaps.slice(0, GAPS_PREVIEW);
  const rest = coverage.gaps.length - shown.length;
  const omitted = coverage.gapCount - coverage.gaps.length;
  const shallow = shallowLanguages(coverage);
  return (
    <Section
      title={`Cobertura · ${plural(coverage.gapCount, "parte sin analizar", "partes sin analizar")}`}
    >
      {!coverage.complete && (
        <p className="text-sm text-warn">El análisis se cortó por un límite: puede faltar algo.</p>
      )}
      {coverage.gapCount === 0 ? (
        coverage.complete && (
          <p className="text-sm break-words text-muted">
            {shallow.length === 0
              ? "Se entendió todo el código encontrado."
              : `No se analiza a fondo: ${shallow.join(", ")}. El resto del código se entendió.`}
          </p>
        )
      ) : (
        <div id={listId} className="flex flex-col gap-2">
          <CoverageGaps gaps={shown} />
          {rest > 0 && (
            <button
              type="button"
              aria-expanded={false}
              aria-controls={listId}
              aria-label={`Ver ${rest} partes más`}
              onClick={() => setExpanded(true)}
              className="self-start rounded-md border border-dashed border-line px-2 py-0.5 font-mono text-xs text-muted hover:border-accent hover:text-accent"
            >
              +{rest}
            </button>
          )}
          {expanded && omitted > 0 && (
            <p className="text-xs text-muted">Y {omitted} más que no se muestran.</p>
          )}
        </div>
      )}
      {coverage.languages.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-sm">
          {coverage.languages.map((language) => (
            <li key={language.name} className="flex items-center gap-2">
              <span className="break-all">{language.name}</span>
              <span
                className={`text-xs ${language.status === "unsupported" ? "text-warn" : "text-muted"}`}
              >
                {STATUS_TEXT[language.status]}
              </span>
              <span className="ml-auto text-xs text-muted">{language.files}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function Sidebar({ info }: { info: GraphInfo }) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const { project, summary, sidebar } = info;
  return (
    <aside
      aria-label="Proyecto"
      className="flex shrink-0 flex-col gap-3 lg:w-60 lg:overflow-y-auto"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen(!open)}
        className="self-start rounded-lg border border-line bg-panel px-3 py-1 text-sm hover:border-accent hover:text-accent lg:hidden"
      >
        {open ? "Ocultar proyecto" : "Ver proyecto, repos y stack"}
      </button>
      <div id={contentId} className={`${open ? "flex" : "hidden"} flex-col gap-5 lg:flex`}>
        <Section title="Proyecto">
          <div className="flex flex-col gap-1">
            <p className="font-medium break-words">{project.name}</p>
            {project.description !== undefined && (
              <p className="text-sm break-words text-muted">{project.description}</p>
            )}
          </div>
          <ul className="flex flex-col gap-0.5 text-sm">
            {summary.byKind.map(({ kind, count }) => (
              <li key={kind} className={`k-${kind} flex items-center gap-2`}>
                <i aria-hidden="true" className="size-2 rounded-xs bg-(--k)" />
                {KIND_LABELS[kind]}
                <span className="ml-auto text-xs text-muted">{count}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title={`Repositorios · ${sidebar.repos.length}`}>
          <ul className="flex flex-col gap-2">
            {sidebar.repos.map((repo) => (
              <Repo key={repo.name} repo={repo} />
            ))}
          </ul>
        </Section>
        <Stack stack={sidebar.stack} omitted={sidebar.stackOmitted} />
        {info.coverage !== undefined && <Coverage coverage={info.coverage} />}
      </div>
    </aside>
  );
}
