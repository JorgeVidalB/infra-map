/**
 * Panel de detalle de un nodo (tarea 4.4, ADR-024), como el del mock: tipo, nombre, descripción,
 * estado, ubicación, enlace, tecnologías, hallazgos por lente y cambios recientes.
 *
 * - Los datos se piden al worker (`loadDetail`), dueño del grafo (D3).
 * - Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React. Los
 *   enlaces pasan por `safeUrl` y se abren con `rel="noopener noreferrer"`. No se construyen
 *   enlaces a archivos del repo (D4).
 * - Con una lente elegida (tarea 5.4, ADR-030, W5), solo los hallazgos de esa lente: los filtra el
 *   worker, y la ficha se vuelve a pedir al cambiar de lente.
 * - Partes del nodo que no se entendieron (tarea 6A.1, ADR-038, K6).
 * - Sin `aria-live`: un lector de pantalla leería el panel entero a cada selección (D7).
 */
import type { Lens, Severity } from "@infra-map/graph-schema";
import { LENSES } from "@infra-map/graph-schema/constants";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import type { DetailFinding, DetailLocation, NodeDetail } from "../graph/detail.ts";
import { ALL_LENSES, type LensFilter } from "../graph/lenses.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { KIND_LABELS, LENS_LABELS } from "../graph/summary.ts";
import { CoverageGaps } from "./CoverageGaps.tsx";
import { plural } from "./plural.ts";

interface DetailPanelProps {
  /** Nodo que se muestra; `undefined` si no hay ninguno que mostrar (D1). */
  nodeId: string | undefined;
  /** Es el nodo de la vista actual, no una selección. */
  isContext: boolean;
  /** Se puede entrar en él desde el panel. */
  canEnter: boolean;
  /** Lente elegida: el panel solo muestra sus hallazgos. */
  lens: LensFilter;
  loadDetail: (nodeId: string, lens: Lens | undefined) => Promise<NodeDetail | undefined>;
  onEnter: (nodeId: string) => void;
  /** Editar la pieza (ADR-060) y sus tareas (ADR-064), bajo su nombre. */
  renderEdit?: ((detail: NodeDetail) => ReactNode) | undefined;
}

const STATUS_LABELS: Readonly<Record<Severity | "none", string>> = {
  info: "Solo informativo",
  // Sale de leer el código: no dice si la pieza está en marcha.
  ok: "Sin avisos",
  warn: "Requiere atención",
  error: "Con falla",
  none: "Sin hallazgos",
};

const PILL_CLASSES: Readonly<Record<Severity | "none", string>> = {
  info: "border-line bg-sunken text-muted",
  ok: "border-ok/30 bg-ok-soft text-ok",
  warn: "border-warn/30 bg-warn-soft text-warn",
  error: "border-err/30 bg-err-soft text-err",
  none: "border-line bg-sunken text-muted",
};

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium" });

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h4>
      {children}
    </section>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all text-accent underline-offset-2 hover:underline"
    >
      {children}
    </a>
  );
}

function LocationText({ location }: { location: DetailLocation }) {
  const repoUrl = safeUrl(location.repoUrl);
  const line = location.line === undefined ? "" : `:${location.line}`;
  return (
    <p className="font-mono text-xs break-all">
      {repoUrl ? <ExternalLink href={repoUrl}>{location.repo}</ExternalLink> : location.repo}
      {` / ${location.path}${line}`}
    </p>
  );
}

function FindingItem({ finding }: { finding: DetailFinding }) {
  const where = finding.location
    ? `${finding.location.path}${finding.location.line === undefined ? "" : `:${finding.location.line}`}`
    : undefined;
  return (
    <li className="flex gap-2 text-sm">
      <span aria-hidden="true" className={`im-dot im-dot-${finding.severity} mt-1.5`} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="sr-only">{STATUS_LABELS[finding.severity]}:</span>
        <span className="break-words">{finding.message}</span>
        {(finding.ruleId !== undefined || where !== undefined) && (
          <span className="font-mono text-xs break-all text-muted">
            {[finding.ruleId, where].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
    </li>
  );
}

function Findings({
  detail,
  canEnter,
  lens,
}: {
  detail: NodeDetail;
  canEnter: boolean;
  lens: LensFilter;
}) {
  const lensName = lens === ALL_LENSES ? undefined : LENS_LABELS[lens].toLowerCase();
  const groups = LENSES.map((id) => ({
    lens: id,
    items: detail.findings.filter((finding) => finding.lens === id),
  })).filter((group) => group.items.length > 0);
  const hidden = detail.findingCount - detail.findings.length;
  return (
    <Section title={lens === ALL_LENSES ? "Hallazgos por lente" : `Hallazgos de ${lensName}`}>
      {groups.length === 0 && (
        <p className="text-sm text-muted">
          {lensName === undefined
            ? "Sin hallazgos en este nodo."
            : `Sin hallazgos de ${lensName} en este nodo.`}
        </p>
      )}
      {groups.map(({ lens: group, items }) => (
        <div key={group} className="flex flex-col gap-1.5">
          {lensName === undefined && <p className="text-xs font-medium">{LENS_LABELS[group]}</p>}
          <ul className="flex flex-col gap-2">
            {items.map((finding) => (
              <FindingItem key={finding.order} finding={finding} />
            ))}
          </ul>
        </div>
      ))}
      {hidden > 0 && (
        <p className="text-xs text-muted">
          Y {hidden} más: se muestran los {detail.findings.length} más graves.
        </p>
      )}
      {detail.innerFindingCount > 0 && (
        <p className="text-xs text-muted">
          {plural(detail.innerFindingCount, "hallazgo", "hallazgos")} más dentro de este nodo
          {canEnter ? ": entra para verlos." : "."}
        </p>
      )}
    </Section>
  );
}

function Commits({ detail }: { detail: NodeDetail }) {
  const { activity } = detail;
  if (!activity) {
    return (
      <Section title="Cambios recientes">
        <p className="text-sm text-muted">Sin datos de actividad.</p>
      </Section>
    );
  }
  const commits = activity.commits ?? [];
  return (
    <Section title="Cambios recientes">
      {commits.length === 0 ? (
        <p className="text-sm text-muted">Sin cambios en los últimos {activity.windowDays} días.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {commits.map((commit) => (
            <li key={`${commit.repo ?? ""}:${commit.sha}`} className="flex gap-2 text-sm">
              <span className="font-mono text-xs text-muted">{commit.sha.slice(0, 7)}</span>
              <span className="min-w-0 flex-1 break-words">{commit.message}</span>
              <span className="text-xs whitespace-nowrap text-muted">
                {dateFormat.format(new Date(commit.date))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Detail({
  detail,
  isContext,
  canEnter,
  onEnter,
  lens,
  edit,
}: {
  detail: NodeDetail;
  edit: ReactNode;
  isContext: boolean;
  canEnter: boolean;
  onEnter: (nodeId: string) => void;
  lens: LensFilter;
}) {
  const status = detail.status ?? "none";
  const url = safeUrl(detail.url);
  const actor = detail.kind === "actor";
  return (
    <>
      <div className={`k-${detail.kind} flex flex-col gap-2`}>
        <p className="flex items-center gap-1.5 font-mono text-[10px] tracking-wider text-(--k) uppercase">
          <i aria-hidden="true" className="size-2 rounded-xs bg-(--k)" />
          {KIND_LABELS[detail.kind]}
          {isContext ? " · vista actual" : ""}
        </p>
        <h3 className="text-lg leading-tight font-semibold break-words">{detail.name}</h3>
        {detail.description !== undefined && (
          <p className="text-sm break-words text-muted">{detail.description}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {!actor && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${PILL_CLASSES[status]}`}
            >
              <i aria-hidden="true" className={`im-dot im-dot-${status}`} />
              {STATUS_LABELS[status]}
            </span>
          )}
          {detail.activity !== undefined && detail.activity.changes > 0 && (
            <span className="rounded-full border border-line bg-sunken px-2.5 py-0.5 text-xs text-muted">
              {detail.activity.changes} cambios en {detail.activity.windowDays} días
            </span>
          )}
        </div>
      </div>

      {edit}
      {detail.location && (
        <Section title="Ubicación">
          <LocationText location={detail.location} />
        </Section>
      )}
      {url && (
        <Section title="Enlace">
          <p className="text-sm">
            <ExternalLink href={url}>{url}</ExternalLink>
          </p>
        </Section>
      )}
      {detail.tech.length > 0 && (
        <Section title="Tecnologías detectadas">
          <ul className="flex flex-wrap gap-1.5">
            {detail.tech.map((tech) => (
              <li
                key={`${tech.name}@${tech.version ?? ""}`}
                className="rounded-md border border-line bg-sunken px-2 py-0.5 text-xs break-all"
              >
                {tech.version === undefined ? tech.name : `${tech.name} ${tech.version}`}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {detail.gaps.length > 0 && (
        <Section title="Sin analizar">
          <CoverageGaps gaps={detail.gaps} />
        </Section>
      )}
      {!actor && <Findings detail={detail} canEnter={canEnter} lens={lens} />}
      {!actor && <Commits detail={detail} />}
      {canEnter && (
        <button
          type="button"
          onClick={() => onEnter(detail.id)}
          className="self-start rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-panel hover:opacity-90"
        >
          Entrar en {detail.name}
        </button>
      )}
    </>
  );
}

export function DetailPanel({
  nodeId,
  isContext,
  canEnter,
  lens,
  loadDetail,
  onEnter,
  renderEdit,
}: DetailPanelProps) {
  const [loaded, setLoaded] = useState<{
    id: string;
    lens: LensFilter;
    node: NodeDetail | undefined;
  }>();
  const fetchDetail = useEffectEvent((id: string, filter: LensFilter) =>
    loadDetail(id, filter === ALL_LENSES ? undefined : filter),
  );

  useEffect(() => {
    if (nodeId === undefined) return undefined;
    let active = true;
    void fetchDetail(nodeId, lens).then((node) => {
      if (active) setLoaded({ id: nodeId, lens, node });
    });
    return () => {
      active = false;
    };
  }, [nodeId, lens]);

  // Mientras llega la ficha nueva, se mantiene la anterior (sin parpadeo).
  const pending = nodeId !== undefined && (loaded?.id !== nodeId || loaded.lens !== lens);
  const detail = nodeId === undefined ? undefined : loaded?.node;

  return (
    <aside
      aria-label="Detalle del nodo"
      aria-busy={pending}
      className="flex shrink-0 flex-col gap-4 rounded-xl border border-line bg-panel p-4 lg:w-80 lg:overflow-y-auto"
    >
      {nodeId === undefined && (
        <p className="text-sm text-muted">Selecciona un nodo para ver su detalle.</p>
      )}
      {nodeId !== undefined && !pending && !detail && (
        <p role="alert" className="text-sm text-err">
          No se pudo cargar el detalle del nodo.
        </p>
      )}
      {detail && (
        <Detail
          detail={detail}
          edit={!pending && renderEdit?.(detail)}
          isContext={isContext && !pending}
          canEnter={canEnter && !pending}
          onEnter={onEnter}
          lens={loaded?.lens ?? ALL_LENSES}
        />
      )}
    </aside>
  );
}
