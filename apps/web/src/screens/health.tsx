/** La salud de cada proyecto en la lista del workspace (ADR-064, T9). */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Light } from "@infra-map/graph-schema/problems";
import type { ApiClient } from "../api/client.ts";
import { reportText, type Health } from "../graph/health.ts";
import { IDLE_POLL_MS, usePolling } from "./analysis.tsx";

/** La salud por proyecto. Se pone al día sola; vacía hasta la primera respuesta. */
export function useHealth(client: ApiClient, workspaceId: string): ReadonlyMap<string, Health> {
  const [data, setData] = useState<ReadonlyMap<string, Health>>(new Map());
  const load = useCallback(async () => {
    const result = await client.health(workspaceId);
    // Si falla, se queda lo último que se supo.
    if (result.ok) setData(new Map(result.value.map((item) => [item.projectId, item])));
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void load();
  }, [load]);
  usePolling(
    useCallback(() => void load(), [load]),
    IDLE_POLL_MS,
  );
  return data;
}

const DOTS: Record<Light, string> = {
  red: "bg-err",
  amber: "bg-warn",
  green: "bg-ok",
  gray: "bg-muted",
};

/** El color solo acompaña: lo que pasa se dice siempre con palabras. */
export function HealthStatus({ health, tasks }: { health: Health; tasks: ReactNode }) {
  const { report } = health;
  if (report === undefined && !tasks) return null;
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {report && (
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-2.5 shrink-0 rounded-full ${DOTS[report.light]}`}
          />
          {reportText(report)}
        </span>
      )}
      {tasks}
    </div>
  );
}
