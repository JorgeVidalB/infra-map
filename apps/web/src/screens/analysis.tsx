/** Análisis en segundo plano (ADR-056): su estado en palabras sencillas y el botón para pedirlo. */
import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { Job, JobError } from "../api/parse.ts";
import { ErrorText, SMALL, useAction } from "../components/ui.tsx";

const PROBLEMS: Record<JobError, string> = {
  no_access: "GitHub ya no nos deja leer este repositorio. Revisa su permiso en GitHub.",
  empty: "El repositorio todavía no tiene código.",
  too_large: "El repositorio es demasiado grande para analizarlo.",
  timeout: "El análisis tardó demasiado y lo hemos parado.",
  github: "GitHub no respondió. Inténtalo otra vez en unos minutos.",
  history_full: "El proyecto ha llegado al máximo de mapas guardados.",
  internal: "Algo falló al analizar el código. Inténtalo otra vez.",
};

/** Cada cuánto se pregunta mientras hay algún análisis en marcha. */
const POLL_MS = 3000;

function isActive(job: Job | undefined): boolean {
  return job?.state === "queued" || job?.state === "running";
}

export interface Analyses {
  /** Si la API analiza repositorios. */
  enabled: boolean;
  of: (projectId: string) => Job | undefined;
  reload: () => void;
}

/** Los análisis de un workspace. Mientras alguno siga en marcha, se ponen al día solos. */
export function useAnalyses(client: ApiClient, workspaceId: string): Analyses {
  const [data, setData] = useState<{ enabled: boolean; items: Job[] }>({
    enabled: false,
    items: [],
  });
  const load = useCallback(async () => {
    const result = await client.jobs(workspaceId);
    // Si falla, se queda lo último que se supo y se vuelve a preguntar.
    if (result.ok) setData(result.value);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void load();
  }, [load]);
  const active = data.items.some(isActive);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [active, load]);
  return {
    enabled: data.enabled,
    of: (projectId) => data.items.find((job) => job.projectId === projectId),
    reload: () => void load(),
  };
}

const TIME = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

function describe(job: Job): string {
  switch (job.state) {
    case "queued":
      return "En espera para analizar el código…";
    case "running":
      return "Analizando el código…";
    case "failed":
      return PROBLEMS[job.error];
    case "done":
      return job.unchanged
        ? `Mapa al día: el código no ha cambiado (${TIME.format(job.finishedAt)})`
        : `Mapa actualizado: ${TIME.format(job.finishedAt)}`;
  }
}

const ACTIONS = {
  none: "Analizar ahora",
  done: "Analizar de nuevo",
  failed: "Reintentar",
} as const;

/** Solo para un proyecto con repositorio y una API que analiza. */
export function AnalysisStatus({
  client,
  workspaceId,
  project,
  analyses,
  canRequest,
}: {
  client: ApiClient;
  workspaceId: string;
  /** `name` es para quien usa un lector de pantalla. */
  project: { id: string; name: string };
  analyses: Analyses;
  /** Dueños y editores. */
  canRequest: boolean;
}) {
  const { busy, error, run } = useAction();
  const job = analyses.of(project.id);
  const action = job === undefined ? ACTIONS.none : isActive(job) ? undefined : actionOf(job);
  const request = async () => {
    await run(() => client.requestAnalysis(workspaceId, project.id));
    analyses.reload();
  };
  // El botón va pegado a su estado, a la izquierda: «Borrar» queda en el otro extremo de la fila.
  return (
    <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 text-xs">
      <span
        role="status"
        className={`min-w-0 ${job?.state === "failed" ? "text-err" : "text-muted"}`}
      >
        {job ? describe(job) : "Todavía no se ha analizado desde GitHub."}
      </span>
      {canRequest && action !== undefined && (
        <button
          type="button"
          className={SMALL}
          disabled={busy}
          aria-label={`${action}: ${project.name}`}
          onClick={() => void request()}
        >
          {action}
        </button>
      )}
      <ErrorText error={error} messages={REQUEST_ERRORS} />
    </div>
  );
}

const REQUEST_ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "este proyecto ya no existe o no tiene repositorio",
};

function actionOf(job: Job): string {
  return job.state === "failed" ? ACTIONS.failed : ACTIONS.done;
}
