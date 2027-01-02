/** La salud de cada proyecto en la lista del workspace (ADR-064, T9). */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Light } from "@infra-map/graph-schema/problems";
import type { ApiClient } from "../api/client.ts";
import { NEW_RULES_TEXT, reportText, type Health } from "../graph/health.ts";
import { IDLE_POLL_MS, usePolling } from "./analysis.tsx";

/**
 * La salud por proyecto; vacía hasta la primera respuesta. Se pone al día sola, y también en cuanto cambia
 * `lastMaps`: con un mapa nuevo hay otro informe. Espera a saberlo para no preguntar dos veces.
 */
export function useHealth(
  client: ApiClient,
  workspaceId: string,
  lastMaps: string | undefined,
): ReadonlyMap<string, Health> {
  const [data, setData] = useState<ReadonlyMap<string, Health>>(new Map());
  const load = useCallback(async () => {
    const result = await client.health(workspaceId);
    // Si falla, se queda lo último que se supo.
    if (result.ok) setData(new Map(result.value.map((item) => [item.projectId, item])));
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    if (lastMaps !== undefined) void load();
  }, [load, lastMaps]);
  usePolling(
    useCallback(() => void load(), [load]),
    IDLE_POLL_MS,
  );
  return data;
}

export const DOTS: Record<Light, string> = {
  red: "bg-err",
  amber: "bg-warn",
  green: "bg-ok",
  gray: "bg-muted",
};

/** La luz de un informe y lo que significa. */
export function ReportStatus({ report }: { report: NonNullable<Health["report"]> }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${DOTS[report.light]}`} />
      {reportText(report)}
    </span>
  );
}

/** El color solo acompaña: lo que pasa se dice siempre con palabras. */
export function HealthStatus({ health, tasks }: { health: Health; tasks: ReactNode }) {
  const { report, newRules } = health;
  if (report === undefined && !newRules && !tasks) return null;
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {report && <ReportStatus report={report} />}
      {newRules && <span>{NEW_RULES_TEXT}</span>}
      {tasks}
    </div>
  );
}
