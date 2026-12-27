/** El historial de un proyecto (ADR-066): sus mapas guardados y qué cambió en cada uno. */
import { useCallback, useState } from "react";
import type { ApiClient } from "../api/client.ts";
import { Loaded, Panel, SMALL, useResource } from "../components/ui.tsx";
import { changesText, isUnchanged, sameAnalyzer, type SavedMap } from "../graph/changes.ts";
import { TIME } from "./analysis.tsx";
import { ReportStatus } from "./health.tsx";

interface ChangesProps {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
  /** El mapa abierto, si se sabe cuál es. */
  openedId: string | undefined;
  /** Abre un mapa; sin id, el último. */
  onOpen: (analysisId: string | undefined) => void;
}

export function ChangesTab({ client, workspaceId, projectId, openedId, onOpen }: ChangesProps) {
  const load = useCallback(
    () => client.savedMaps(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result } = useResource(load);
  return (
    <Panel title="Historial del mapa">
      <Loaded result={result}>
        {(maps) => <History maps={maps} openedId={openedId} onOpen={onOpen} />}
      </Loaded>
    </Panel>
  );
}

function History({
  maps,
  openedId,
  onOpen,
}: Pick<ChangesProps, "openedId" | "onOpen"> & { maps: SavedMap[] }) {
  const [showAll, setShowAll] = useState(false);
  // El último y el abierto se ven siempre, aunque no cambiaran nada.
  const isQuiet = (map: SavedMap, i: number) => i > 0 && map.id !== openedId && isUnchanged(map);
  const quiet = maps.filter(isQuiet).length;
  return (
    <>
      <p className="text-sm text-muted">
        Cada mapa dice qué cambió respecto al anterior. Mover código de sitio dentro de un archivo
        no cuenta.
      </p>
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
            />
          ),
        )}
      </ol>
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
}: {
  map: SavedMap;
  previous: SavedMap | undefined;
  isLast: boolean;
  isOpen: boolean;
  onOpen: () => void;
}) {
  const when = TIME.format(map.createdAt);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium">{when}</span>
          {isLast && <span className="text-muted">El último</span>}
          {map.commitSha !== undefined && (
            <code className="text-xs text-muted">{map.commitSha.slice(0, 7)}</code>
          )}
        </p>
        <p>{summaryOf(map, previous)}</p>
        {map.report && <ReportStatus report={map.report} />}
        {previous && map.changes && !isUnchanged(map) && <AnalyzerNote from={previous} to={map} />}
      </div>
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
  return previous ? "Sin resumen: es de antes de guardarlo" : "El primero que se guarda";
}

/** Una regla nueva encuentra lo que ya estaba (ADR-066, H6). */
function AnalyzerNote({ from, to }: { from: SavedMap; to: SavedMap }) {
  if (sameAnalyzer(from.analyzerVersion, to.analyzerVersion) !== false) return null;
  return (
    <p className="text-xs text-muted">
      Infra Map cambió su forma de analizar entre estos dos mapas: parte de los cambios puede venir
      de ahí y no de tu código.
    </p>
  );
}

/** Con un mapa que no es el último: se mira, pero no se cambia nada desde él (H9). */
export function OldMapNotice({ onClose }: { onClose: () => void }) {
  return (
    <p
      role="status"
      className="mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn"
    >
      Estás viendo un mapa anterior, solo para mirar.
      <button type="button" className={SMALL} onClick={onClose}>
        Volver al último mapa
      </button>
    </p>
  );
}
