/**
 * Vista provisional de un grafo válido (tarea 4.1, ADR-021, W1): proyecto, recuentos y nodos por
 * nivel con sus tecnologías. La 4.2 la sustituye por el lienzo.
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React, sin
 * `dangerouslySetInnerHTML`, y los enlaces solo se crean para URLs http(s).
 */
import type { Graph, Node, ValidationIssue } from "@infra-map/graph-schema";
import { safeUrl } from "../graph/safe-url.ts";
import { KIND_LABELS, summarize } from "../graph/summary.ts";

interface GraphSummaryProps {
  graph: Graph;
  warnings: readonly ValidationIssue[];
  onClose: () => void;
}

const LEVEL_NAMES: Readonly<Record<number, string>> = {
  1: "Sistema",
  2: "Contenedores",
  3: "Componentes",
  4: "Detalle",
};

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

export function GraphSummary({ graph, warnings, onClose }: GraphSummaryProps) {
  const summary = summarize(graph);
  const { generator, generatedAt } = graph.analysis;
  return (
    <section aria-labelledby="summary-title" className="flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="summary-title" className="text-2xl font-semibold">
            {graph.project.name}
          </h2>
          <p className="text-sm text-slate-400">
            {generator.name} {generator.version} · {dateFormat.format(new Date(generatedAt))} ·
            contrato {graph.schemaVersion}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800"
        >
          Abrir otro
        </button>
      </header>

      {warnings.length > 0 && (
        <ul className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-100">
          {warnings.map((warning) => (
            <li key={`${warning.path}:${warning.message}`}>{warning.message}</li>
          ))}
        </ul>
      )}

      <dl className="grid grid-cols-3 gap-3 text-center">
        <Stat label="Nodos" value={summary.nodeCount} />
        <Stat label="Relaciones" value={summary.edgeCount} />
        <Stat label="Hallazgos" value={summary.findingCount} />
      </dl>

      <ul aria-label="Nodos por tipo" className="flex flex-wrap gap-2">
        {summary.byKind.map(({ kind, count }) => (
          <li key={kind} className="rounded-full bg-slate-800 px-3 py-1 text-xs">
            {KIND_LABELS[kind]} · {count}
          </li>
        ))}
      </ul>

      {summary.levels.map(({ level, nodes }) => (
        <section key={level} aria-labelledby={`level-${level}`} className="flex flex-col gap-2">
          <h3 id={`level-${level}`} className="text-sm font-medium text-slate-300">
            Nivel {level} · {LEVEL_NAMES[level] ?? ""} ({nodes.length})
          </h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {nodes.map((node) => (
              <NodeCard key={node.id} node={node} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-slate-900/60 p-3">
      <dt className="text-xs text-slate-400">{label}</dt>
      <dd className="text-2xl font-semibold">{value}</dd>
    </div>
  );
}

function NodeCard({ node }: { node: Node }) {
  const url = safeUrl(node.url);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium break-words">{node.name}</span>
        <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
          {KIND_LABELS[node.kind]}
        </span>
      </div>
      <code className="text-xs break-all text-slate-500">{node.id}</code>
      {node.description && <p className="text-sm text-slate-300">{node.description}</p>}
      {node.location && (
        <p className="text-xs text-slate-400">
          {node.location.repo}: <code className="break-all">{node.location.path}</code>
        </p>
      )}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs break-all text-sky-400 hover:underline"
        >
          {url}
        </a>
      )}
      {node.tech && (
        <ul aria-label="Tecnologías" className="flex flex-wrap gap-1">
          {node.tech.map((tech) => (
            <li key={tech.name} className="rounded bg-slate-800 px-1.5 py-0.5 text-xs">
              {tech.version ? `${tech.name} ${tech.version}` : tech.name}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
