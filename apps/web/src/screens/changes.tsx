/** El historial de un proyecto (ADR-066): sus mapas guardados, qué cambió en cada uno y la comparación de dos. */
import { useCallback, useState } from "react";
import type { ApiClient } from "../api/client.ts";
import { Rows } from "../components/Rows.tsx";
import { Loaded, Panel, SMALL, useResource } from "../components/ui.tsx";
import { sameAnalyzer } from "@infra-map/graph-schema/compare";
import { changesText, isUnchanged, type SavedMap } from "../graph/changes.ts";
import { readCompare, readViewParams, routeSearchFor, readVersion } from "../navigation/url.ts";
import { TIME } from "./analysis.tsx";
import { Comparison, type ComparisonProps, type MapPair } from "./comparison.tsx";
import { ReportStatus } from "./health.tsx";

interface ChangesProps extends Pick<
  ComparisonProps,
  "workspaceId" | "projectId" | "repository" | "createService"
> {
  client: ApiClient;
  /** El mapa abierto, si se sabe cuál es. */
  openedId: string | undefined;
  /** Abre un mapa; sin id, el último. */
  onOpen: (analysisId: string | undefined) => void;
  /** Va a una pieza del mapa abierto. */
  onShowNode: (viewId: string, nodeId: string) => void;
}

/** La comparación va en la URL, sin añadir entradas al historial del navegador. */
function writePair(compare: MapPair | undefined) {
  const target = { ...readViewParams(location.search), screen: "changes", compare } as const;
  const search = routeSearchFor(target, readVersion(location.search));
  history.replaceState(history.state, "", `${location.pathname}${search}`);
}

export function ChangesTab({ client, openedId, onOpen, onShowNode, ...project }: ChangesProps) {
  const { workspaceId, projectId } = project;
  const [pair, setPair] = useState(() => readCompare(location.search));
  const compare = (next: MapPair | undefined) => {
    writePair(next);
    setPair(next);
  };
  const load = useCallback(
    () => client.savedMaps(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result } = useResource(load);
  return (
    <>
      {pair && result?.ok && (
        <Comparison
          {...project}
          maps={result.value}
          pair={pair}
          onShowNode={pair.to === openedId ? onShowNode : undefined}
          onChange={compare}
          onClose={() => compare(undefined)}
        />
      )}
      <Panel title="Historial del mapa">
        <Loaded result={result}>
          {(maps) => (
            <History maps={maps} openedId={openedId} onOpen={onOpen} onCompare={compare} />
          )}
        </Loaded>
      </Panel>
    </>
  );
}

function History({
  maps,
  openedId,
  onOpen,
  onCompare,
}: Pick<ChangesProps, "openedId" | "onOpen"> & {
  maps: SavedMap[];
  onCompare: (pair: MapPair) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  // El último y el abierto se ven siempre, aunque no cambiaran nada.
  const isQuiet = (map: SavedMap, i: number) => i > 0 && map.id !== openedId && isUnchanged(map);
  const quiet = maps.filter(isQuiet).length;
  return (
    <>
      <p className="text-sm text-muted">Cada mapa dice qué cambió respecto al anterior.</p>
      <details className="text-sm text-muted">
        <summary className="cursor-pointer">Qué cuenta como cambio</summary>
        <p className="mt-2">
          Las piezas, sus tecnologías, las conexiones y los avisos. Mover código de sitio dentro de
          un archivo no cuenta.
        </p>
      </details>
      <Rows>
        <ol aria-label="Mapas guardados" className="flex flex-col divide-y divide-line">
          {maps.map((map, i) =>
            !showAll && isQuiet(map, i) ? null : (
              <MapRow
                key={map.id}
                map={map}
                previous={maps[i + 1]}
                isLast={i === 0}
                isOpen={map.id === openedId}
                onOpen={() => onOpen(i === 0 ? undefined : map.id)}
                onCompare={onCompare}
              />
            ),
          )}
        </ol>
      </Rows>
      {quiet > 0 && (
        <button
          type="button"
          aria-pressed={showAll}
          className={`${SMALL} self-start`}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll
            ? "Ocultar los mapas sin cambios"
            : `Ver también los mapas sin cambios (${quiet})`}
        </button>
      )}
    </>
  );
}

function MapRow({
  map,
  previous,
  isLast,
  isOpen,
  onOpen,
  onCompare,
}: {
  map: SavedMap;
  previous: SavedMap | undefined;
  isLast: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onCompare: (pair: MapPair) => void;
}) {
  const when = TIME.format(map.createdAt);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium">{when}</span>
          {isLast && <span className="text-muted">El último</span>}
          {map.commitSha !== undefined && (
            <span className="text-xs text-muted">
              Versión del código: <code>{map.commitSha.slice(0, 7)}</code>
            </span>
          )}
        </p>
        <p>{summaryOf(map, previous)}</p>
        {map.report && <ReportStatus report={map.report} />}
        {previous && map.changes && !isUnchanged(map) && <AnalyzerNote from={previous} to={map} />}
      </div>
      {previous && !isUnchanged(map) && (
        <button
          type="button"
          className={SMALL}
          onClick={() => onCompare({ from: previous.id, to: map.id })}
        >
          Ver qué cambió<span className="sr-only"> en el mapa del {when}</span>
        </button>
      )}
      {isOpen ? (
        <span className="text-xs text-muted">Abierto</span>
      ) : (
        <button type="button" className={SMALL} onClick={onOpen}>
          Abrir<span className="sr-only"> el mapa del {when}</span>
        </button>
      )}
    </li>
  );
}

function summaryOf({ changes }: SavedMap, previous: SavedMap | undefined): string {
  if (changes) return changesText(changes);
  return previous
    ? "Sin resumen: este mapa es anterior a esta función. Pulsa «Ver qué cambió» para compararlo."
    : "El primero que se guarda";
}

/** Una regla nueva encuentra lo que ya estaba (ADR-066, H6). */
function AnalyzerNote({ from, to }: { from: SavedMap; to: SavedMap }) {
  if (sameAnalyzer(from.analyzerVersion, to.analyzerVersion) !== false) return null;
  return (
    <p className="text-xs text-muted">
      Infra Map mejoró su forma de analizar desde el mapa anterior. Algunas diferencias pueden
      deberse a eso y no a cambios en tu proyecto.
    </p>
  );
}

/** Con un mapa que no es el último: se mira, pero no se cambia nada desde él (H9). */
export function OldMapNotice({
  client,
  workspaceId,
  projectId,
  version,
  onClose,
}: Pick<ChangesProps, "client" | "workspaceId" | "projectId"> & {
  version: string;
  onClose: () => void;
}) {
  const load = useCallback(
    () => client.savedMaps(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result } = useResource(load);
  // Mientras carga, o si falla, el aviso sale sin la fecha.
  const map = result?.ok ? result.value.find(({ id }) => id === version) : undefined;
  return (
    <p
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      Estás viendo un mapa anterior{map && `, del ${TIME.format(map.createdAt)}`}, solo para mirar.
      <button type="button" className={SMALL} onClick={onClose}>
        Volver al último mapa
      </button>
    </p>
  );
}
