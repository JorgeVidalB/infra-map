/** La comparación entre dos mapas de un proyecto (ADR-066): elegirlos y ver qué cambió. */
import { useEffect, useState, type ReactNode } from "react";
import { plural } from "../components/plural.ts";
import { LEVEL_LABELS, LEVEL_STYLES } from "../components/report-styles.ts";
import { Field, INPUT, Panel, SMALL } from "../components/ui.tsx";
import { changesText, type SavedMap } from "../graph/changes.ts";
import type {
  Compared,
  ComparedPiece,
  ComparedProblem,
  ComparisonData,
} from "../graph/comparison.ts";
import type { CompareResult, GraphService } from "../worker/protocol.ts";
import { TIME } from "./analysis.tsx";
import { ReportStatus } from "./health.tsx";

/** Los dos mapas que se comparan, por su id: `from` es el más antiguo. */
export interface MapPair {
  from: string;
  to: string;
}

type ShowNode = (viewId: string, nodeId: string) => void;

export interface ComparisonProps {
  /** Los guardados, del más reciente al más antiguo. */
  maps: readonly SavedMap[];
  pair: MapPair;
  workspaceId: string;
  projectId: string;
  /** Su repositorio de GitHub, si está conectado. */
  repository: string | undefined;
  createService: () => GraphService;
  /** Va a una pieza en el mapa abierto; sin valor, el abierto no es el segundo. */
  onShowNode: ShowNode | undefined;
  onChange: (pair: MapPair) => void;
  onClose: () => void;
}

/** Compara en un worker propio, que se cierra al terminar o si ya no hace falta. */
function useComparison({
  createService,
  workspaceId,
  projectId,
  pair: { from, to },
}: Pick<ComparisonProps, "createService" | "workspaceId" | "projectId" | "pair">) {
  const key = `${from}/${to}`;
  const [done, setDone] = useState<{ key: string; result: CompareResult } | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const service = createService();
    void service.compare({ workspaceId, projectId, from, to }).then((result) => {
      if (active) setDone({ key, result });
      service.dispose();
    });
    return () => {
      active = false;
      service.dispose();
    };
  }, [createService, workspaceId, projectId, from, to, key]);
  return done?.key === key ? done.result : undefined;
}

export function Comparison(props: ComparisonProps) {
  const { maps, pair, repository, onShowNode, onChange, onClose } = props;
  const result = useComparison(props);
  const url = githubCompareUrl(repository, maps, pair);
  // Elegidos al revés, se ordenan: siempre se cuenta de antes a después.
  const choose = (a: string, b: string) => {
    const [from, to] = [a, b].toSorted((x, y) => positionOf(maps, y) - positionOf(maps, x));
    if (from !== undefined && to !== undefined && from !== to) onChange({ from, to });
  };
  return (
    <Panel title="Qué cambió">
      <div className="flex flex-wrap items-end gap-4">
        <MapPicker
          label="Desde"
          maps={maps}
          value={pair.from}
          other={pair.to}
          onPick={(id) => choose(id, pair.to)}
        />
        <MapPicker
          label="Hasta"
          maps={maps}
          value={pair.to}
          other={pair.from}
          onPick={(id) => choose(pair.from, id)}
        />
        <button type="button" className={SMALL} onClick={onClose}>
          Cerrar la comparación
        </button>
      </div>
      {result === undefined ? (
        <p role="status" className="text-sm text-muted">
          Comparando los dos mapas…
        </p>
      ) : result.ok ? (
        <Differences data={result.data} onShowNode={onShowNode} />
      ) : (
        <p role="alert" className="text-sm text-err">
          No se pudieron comparar: {result.message}.
        </p>
      )}
      {url !== undefined && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer noopener"
          className="self-start text-sm text-accent underline"
        >
          Ver el cambio en GitHub
        </a>
      )}
    </Panel>
  );
}

const positionOf = (maps: readonly SavedMap[], id: string) =>
  maps.findIndex((map) => map.id === id);

const FULL_NAME = /^[\w.-]+\/[\w.-]+$/;

/** Con el repositorio conectado y los commits guardados, nunca con texto del mapa. */
function githubCompareUrl(
  repository: string | undefined,
  maps: readonly SavedMap[],
  { from, to }: MapPair,
): string | undefined {
  const commitOf = (id: string) => maps.find((map) => map.id === id)?.commitSha;
  const [before, after] = [commitOf(from), commitOf(to)];
  if (repository === undefined || !FULL_NAME.test(repository)) return undefined;
  if (before === undefined || after === undefined || before === after) return undefined;
  return `https://github.com/${repository}/compare/${before}...${after}`;
}

function MapPicker({
  label,
  maps,
  value,
  other,
  onPick,
}: {
  label: string;
  maps: readonly SavedMap[];
  value: string;
  other: string;
  onPick: (id: string) => void;
}) {
  return (
    <Field label={label}>
      <select className={INPUT} value={value} onChange={(event) => onPick(event.target.value)}>
        {maps.map(({ id, createdAt }, i) => (
          <option key={id} value={id} disabled={id === other}>
            {TIME.format(createdAt)}
            {i === 0 ? " (el último)" : ""}
          </option>
        ))}
      </select>
    </Field>
  );
}

function Differences({
  data,
  onShowNode,
}: {
  data: ComparisonData;
  onShowNode: ShowNode | undefined;
}) {
  const { before, after, counts, renamed } = data;
  return (
    <div className="flex flex-col gap-5 text-sm">
      <div className="flex flex-col gap-2">
        <p className="font-medium">{changesText(counts, renamed)}</p>
        <ul className="flex flex-col gap-1">
          <li className="flex flex-wrap gap-x-2">
            Antes: <ReportStatus report={before.report} />
          </li>
          <li className="flex flex-wrap gap-x-2">
            Después: <ReportStatus report={after.report} />
          </li>
        </ul>
      </div>
      <Cautions data={data} />
      <Problems title="Avisos nuevos" list={data.newProblems} onShowNode={onShowNode} />
      {/* Nunca «arreglados»: también dejan de salir si se borró el archivo o no se pudo leer (H5). */}
      <Problems title="Avisos que ya no aparecen" list={data.lostProblems} />
      <Pieces title="Piezas nuevas" list={data.added} onShowNode={onShowNode} />
      <Pieces title="Piezas que ya no están" list={data.removed} />
      <Section title="Piezas que cambiaron" list={data.changed}>
        {({ id, name, viewId, details }) => (
          <Row
            key={id}
            name={name}
            onShow={onShowNode && (() => onShowNode(viewId, id))}
            details={details}
          />
        )}
      </Section>
      <Section title="Conexiones nuevas" list={data.newEdges}>
        {({ key, from, to, how }) => <Row key={key} name={`${from} → ${to}`} details={[how]} />}
      </Section>
      <Section title="Conexiones que ya no están" list={data.lostEdges}>
        {({ key, from, to, how }) => <Row key={key} name={`${from} → ${to}`} details={[how]} />}
      </Section>
    </div>
  );
}

/** Por qué parte de lo que sale puede no venir del código. */
function Cautions({ data }: { data: ComparisonData }) {
  const { before, after } = data;
  const notes = [
    ...(after.complete
      ? []
      : ["El segundo mapa quedó incompleto: puede faltar algo que sigue en el código."]),
    ...(before.complete
      ? []
      : ["El primer mapa quedó incompleto: puede salir como nuevo algo que ya estaba."]),
    ...(data.sameAnalyzer === false
      ? [
          "Infra Map mejoró su forma de analizar entre estos dos mapas. Algunas diferencias pueden deberse a eso y no a cambios en tu proyecto.",
        ]
      : []),
    ...(data.sameAnalyzer === undefined
      ? [
          "Alguno de estos mapas es antiguo. Algunas diferencias pueden deberse a mejoras de Infra Map y no a cambios en tu proyecto.",
        ]
      : []),
  ];
  if (notes.length === 0) return null;
  return (
    <ul
      aria-label="Ten en cuenta"
      className="flex flex-col gap-1 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-warn"
    >
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

function Section<T>({
  title,
  list: { items, total },
  children,
}: {
  title: string;
  list: Compared<T>;
  children: (item: T) => ReactNode;
}) {
  if (total === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="font-semibold">
        {title} ({total})
      </h3>
      <ul className="flex flex-col divide-y divide-line">{items.map(children)}</ul>
      {total > items.length && <p className="text-xs text-muted">Y {total - items.length} más.</p>}
    </section>
  );
}

function Row({
  name,
  badge,
  details,
  onShow,
}: {
  name: string;
  badge?: ReactNode;
  details: readonly string[];
  onShow?: (() => void) | undefined;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words">
          {badge}
          {name}
        </span>
        {details.map((detail) => (
          <span key={detail} className="text-xs break-words text-muted">
            {detail}
          </span>
        ))}
      </div>
      {onShow && (
        <button type="button" className={SMALL} onClick={onShow}>
          Ver en el mapa<span className="sr-only">: {name}</span>
        </button>
      )}
    </li>
  );
}

function Pieces({
  title,
  list,
  onShowNode,
}: {
  title: string;
  list: Compared<ComparedPiece>;
  onShowNode?: ShowNode | undefined;
}) {
  return (
    <Section title={title} list={list}>
      {({ id, name, kind, parent, viewId, inside, maybeMoved }) => (
        <Row
          key={id}
          name={name}
          onShow={onShowNode && (() => onShowNode(viewId, id))}
          details={[
            parent === undefined ? kind : `${kind}, en ${parent}`,
            ...(inside === 0 ? [] : [`Con ${plural(inside, "pieza", "piezas")} dentro`]),
            ...(maybeMoved
              ? [
                  "Puede ser la misma en otra carpeta: hay una igual entre las nuevas y las que ya no están",
                ]
              : []),
          ]}
        />
      )}
    </Section>
  );
}

function Problems({
  title,
  list,
  onShowNode,
}: {
  title: string;
  list: Compared<ComparedProblem>;
  onShowNode?: ShowNode | undefined;
}) {
  return (
    <Section title={title} list={list}>
      {({ key, level, title: name, piece, pieceId, viewId, path, count }) => (
        <Row
          key={key}
          name={name}
          badge={
            <span
              className={`mr-2 inline-block rounded-md px-2 py-0.5 text-xs font-medium ${LEVEL_STYLES[level]}`}
            >
              {LEVEL_LABELS[level]}
            </span>
          }
          onShow={onShowNode && (() => onShowNode(viewId, pieceId))}
          details={[
            `En ${piece}${count === 1 ? "" : `, ${count} veces`}`,
            ...(path === undefined ? [] : [path]),
          ]}
        />
      )}
    </Section>
  );
}
