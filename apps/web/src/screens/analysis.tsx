/**
 * Análisis en segundo plano (ADR-056): su estado en palabras sencillas y el botón para pedirlo. El mapa
 * se actualiza solo (ADR-057): se avisa si GitHub ya no deja leer el código y si hay un mapa más nuevo.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { Job, JobError, RepositoryAccess } from "../api/parse.ts";
import { ErrorText, SMALL, useAction, useResource } from "../components/ui.tsx";

const PROBLEMS: Record<JobError, string> = {
  no_access: "GitHub ya no nos deja leer este repositorio. Revisa su permiso en GitHub.",
  empty:
    "El repositorio todavía no tiene código. Súbelo a su rama principal y el mapa se creará solo.",
  too_large: "El repositorio es demasiado grande para analizarlo.",
  timeout: "El análisis tardó demasiado y lo hemos parado.",
  github: "GitHub no respondió. Inténtalo otra vez en unos minutos.",
  history_full: "El proyecto ha llegado al máximo de mapas guardados.",
  internal: "Algo falló al analizar el código. Inténtalo otra vez.",
};

/** Cada cuánto se pregunta mientras hay algún análisis en marcha. */
export const POLL_MS = 3000;
/** Y cuando no hay ninguno, por si llega código nuevo. Solo con la pestaña a la vista. */
export const IDLE_POLL_MS = 60_000;

/** Llama a `check` cada cierto tiempo mientras la pestaña está a la vista. */
export function usePolling(check: () => void, everyMs: number) {
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) check();
    }, everyMs);
    return () => clearInterval(timer);
  }, [check, everyMs]);
}

function isActive(job: Job | undefined): boolean {
  return job?.state === "queued" || job?.state === "running";
}

export interface Analyses {
  /** Si la API ya respondió, o falló, alguna vez. */
  checked: boolean;
  /** Si la API analiza repositorios. */
  enabled: boolean;
  of: (projectId: string) => Job | undefined;
  /** Cambia cuando termina un análisis; nada hasta la primera respuesta. */
  lastMaps: string | undefined;
  reload: () => Promise<void>;
}

/** Los análisis de un workspace. Mientras alguno siga en marcha, se ponen al día solos. */
export function useAnalyses(client: ApiClient, workspaceId: string): Analyses {
  const [data, setData] = useState<{ enabled: boolean; items: Job[] }>({
    enabled: false,
    items: [],
  });
  const [checked, setChecked] = useState(false);
  const load = useCallback(async () => {
    const result = await client.jobs(workspaceId);
    // Si falla, se queda lo último que se supo y se vuelve a preguntar.
    if (result.ok) setData(result.value);
    setChecked(true);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void load();
  }, [load]);
  const active = data.items.some(isActive);
  const poll = useCallback(() => void load(), [load]);
  usePolling(poll, active ? POLL_MS : IDLE_POLL_MS);
  return {
    checked,
    enabled: data.enabled,
    of: (projectId) => data.items.find((job) => job.projectId === projectId),
    lastMaps: !checked
      ? undefined
      : data.items
          .flatMap((job) =>
            job.state === "done" ? [`${job.projectId} ${job.finishedAt.getTime()}`] : [],
          )
          .toSorted()
          .join(),
    reload: load,
  };
}

/** Los repositorios conectados. Se ponen al día solos: el permiso se puede quitar en GitHub. */
export function useConnections(client: ApiClient, workspaceId: string) {
  const load = useCallback(() => client.github(workspaceId), [client, workspaceId]);
  const { result, reload, refresh } = useResource(load);
  usePolling(refresh, IDLE_POLL_MS);
  return { result, reload };
}

/** Sin permiso en GitHub no se analiza; si había mapa, se conserva. */
const LOST: Record<Exclude<RepositoryAccess, "ok">, string> = {
  removed:
    "En GitHub nos quitaron el permiso para leer este repositorio, así que ya no podemos analizarlo. Si tenía mapa, se conserva.",
  suspended:
    "La app está en pausa en GitHub. El mapa volverá a actualizarse solo cuando la reactiven.",
};

export const TIME = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

const HOUR = new Intl.DateTimeFormat("es", { timeStyle: "short" });
/** Con menos espera no compensa ofrecer el botón: ya va a empezar. */
const RESTING_MS = 30_000;

/** Espera al descanso entre dos análisis automáticos; pedirlo a mano se lo salta. */
function isResting(job: Job | undefined): boolean {
  return job?.state === "queued" && job.startsAt.getTime() - Date.now() > RESTING_MS;
}

function describe(job: Job): string {
  switch (job.state) {
    case "queued":
      return isResting(job)
        ? `Hay cambios en el código: se analizarán a las ${HOUR.format(job.startsAt)}`
        : "En espera para analizar el código…";
    case "running":
      return "Analizando el código…";
    case "failed":
      return PROBLEMS[job.error];
    case "done":
      return job.unchanged
        ? `Mapa al día: ni el código ni las reglas han cambiado (${TIME.format(job.finishedAt)})`
        : `Mapa actualizado: ${TIME.format(job.finishedAt)}`;
  }
}

const DAY = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });

/** Lo mismo en pocas palabras, para una tabla. */
export function shortAnalysis(
  job: Job | undefined,
  access: RepositoryAccess,
  newRules: boolean,
): { text: string; tone: string } {
  if (access === "removed") return { text: "Sin permiso", tone: "font-semibold text-err" };
  if (access === "suspended") return { text: "App en pausa", tone: "font-semibold text-err" };
  const tone = "text-muted";
  switch (job?.state) {
    case undefined:
      return { text: "Sin analizar", tone };
    case "queued":
      return { text: isResting(job) ? "Hay cambios" : "En espera…", tone };
    case "running":
      return { text: "Analizando…", tone };
    case "failed":
      return { text: "Falló el análisis", tone: "font-semibold text-err" };
    case "done":
      if (newRules) return { text: "Reglas nuevas", tone: "text-warn" };
      return {
        text: `Al día · ${DAY.format(job.finishedAt)}`,
        tone,
      };
  }
}

const ACTIONS = {
  none: "Analizar ahora",
  done: "Analizar de nuevo",
  failed: "Reintentar",
} as const;

/** Solo para un proyecto con repositorio y una API que analiza. */
const IN_LINE = "flex w-full flex-wrap items-center gap-x-3 gap-y-2 text-xs";
const STACKED = "flex flex-wrap gap-x-3 gap-y-2 text-sm [&>[role=status]]:w-full";

export function AnalysisStatus({
  client,
  workspaceId,
  project,
  analyses,
  canRequest,
  access = "ok",
  reconnect,
  stacked = false,
}: {
  /** En una columna estrecha: una cosa por línea. */
  stacked?: boolean;
  client: ApiClient;
  workspaceId: string;
  /** `name` es para quien usa un lector de pantalla. */
  project: { id: string; name: string };
  analyses: Analyses;
  /** Dueños y editores. */
  canRequest: boolean;
  access?: RepositoryAccess | undefined;
  /** Cómo volver a conectar el repositorio, si nos quitaron el permiso y la persona puede. */
  reconnect?: ReactNode;
}) {
  const { busy, error, run } = useAction();
  const job = analyses.of(project.id);
  const action = actionOf(job);
  const request = async () => {
    await run(() => client.requestAnalysis(workspaceId, project.id));
    await analyses.reload();
  };
  if (access !== "ok") {
    return (
      <div className={stacked ? STACKED : IN_LINE}>
        <span role="status" className="min-w-0 text-err">
          {LOST[access]}
        </span>
        {access === "removed" && reconnect}
      </div>
    );
  }
  // El botón va pegado a su estado, a la izquierda: «Borrar» queda en el otro extremo de la fila.
  return (
    <div className={stacked ? STACKED : IN_LINE}>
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

function actionOf(job: Job | undefined): string | undefined {
  if (job === undefined || isResting(job)) return ACTIONS.none;
  if (isActive(job)) return undefined;
  return job.state === "failed" ? ACTIONS.failed : ACTIONS.done;
}

/**
 * Aviso de que hay un mapa más nuevo que el abierto (ADR-057, K6). No lo cambia solo: la persona
 * perdería el punto que está mirando.
 */
export function NewMapNotice({
  client,
  workspaceId,
  projectId,
  onFound,
  onOpen,
}: {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
  /** Al encontrarlo. */
  onFound: () => void;
  onOpen: () => void;
}) {
  // El primero que se ve es el que se está abriendo.
  const [ids, setIds] = useState<{ first: string; last: string } | undefined>(undefined);
  const load = useCallback(async () => {
    const result = await client.lastAnalysis(workspaceId, projectId);
    const last = result.ok ? result.value[0] : undefined;
    if (last !== undefined) setIds((seen) => ({ first: seen?.first ?? last, last }));
  }, [client, workspaceId, projectId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void load();
  }, [load]);
  usePolling(
    useCallback(() => void load(), [load]),
    IDLE_POLL_MS,
  );
  const isNew = ids !== undefined && ids.first !== ids.last;
  useEffect(() => {
    if (isNew) onFound();
  }, [isNew, onFound]);
  return (
    <div role="status">
      {isNew && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent px-3 py-2 text-sm">
          Hay un mapa más nuevo de este proyecto.
          <button type="button" className={SMALL} onClick={onOpen}>
            Ver el mapa nuevo
          </button>
        </p>
      )}
    </div>
  );
}
