/**
 * Comprobaciones de GitHub Actions (ADR-059): si el último cambio de un proyecto pasa las suyas, en
 * palabras sencillas. Siempre dice cuándo se miró, para que un dato viejo no parezca actual.
 */
import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { Check, ProjectChecks } from "../api/parse.ts";
import { ErrorText, SMALL, useAction } from "../components/ui.tsx";
import { safeUrl } from "../graph/safe-url.ts";
import { IDLE_POLL_MS, TIME, usePolling } from "./analysis.tsx";

export interface ChecksResource {
  /** Si la API lee las comprobaciones. */
  enabled: boolean;
  of: (projectId: string) => ProjectChecks | undefined;
  reload: () => Promise<void>;
}

/** Las comprobaciones de los proyectos de un workspace. Se ponen al día solas. */
export function useChecks(client: ApiClient, workspaceId: string): ChecksResource {
  const [data, setData] = useState<{ enabled: boolean; items: ProjectChecks[] }>({
    enabled: false,
    items: [],
  });
  const load = useCallback(async () => {
    const result = await client.checks(workspaceId);
    // Si falla, se queda lo último que se supo y se vuelve a preguntar.
    if (result.ok) setData(result.value);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void load();
  }, [load]);
  usePolling(
    useCallback(() => void load(), [load]),
    IDLE_POLL_MS,
  );
  return {
    enabled: data.enabled,
    of: (projectId) => data.items.find((item) => item.projectId === projectId),
    reload: load,
  };
}

/** Con más que fallan, se dice cuántas son. */
const NAMED_MAX = 2;

function namesOf(checks: Check[]): string {
  const names = checks.slice(0, NAMED_MAX).map((check) => `«${check.name}»`);
  const more = checks.length - names.length;
  return more > 0 ? `${names.join(", ")} y ${more} más` : names.join(" y ");
}

interface Summary {
  tone: string;
  text: string;
  /** La ejecución que hay que mirar. */
  url?: string | undefined;
}

export function summarizeChecks({
  allowed,
  checks,
}: Pick<ProjectChecks, "allowed" | "checks">): Summary {
  if (!allowed) {
    return {
      tone: "text-muted",
      text: "Para saber si las comprobaciones pasan, falta aprobar un permiso nuevo en GitHub.",
    };
  }
  const by = (state: Check["state"]) => checks.filter((check) => check.state === state);
  const [failed, running, stopped] = [by("failed"), by("running"), by("stopped")];
  if (failed.length > 0) {
    const verb = failed.length === 1 ? "Falló" : "Fallaron";
    return { tone: "text-err", text: `${verb} ${namesOf(failed)} en GitHub.`, url: failed[0]?.url };
  }
  if (running.length > 0) {
    return { tone: "text-muted", text: "Comprobando el último cambio…", url: running[0]?.url };
  }
  if (stopped.length > 0) {
    const verb = stopped.length === 1 ? "No terminó" : "No terminaron";
    return { tone: "text-warn", text: `${verb} ${namesOf(stopped)}.`, url: stopped[0]?.url };
  }
  return checks.length > 0
    ? { tone: "text-ok", text: "Las comprobaciones pasaron." }
    : { tone: "text-muted", text: "Este proyecto no tiene comprobaciones automáticas en GitHub." };
}

/** Lo mismo en pocas palabras, para una tabla. */
export function shortChecks(item: ProjectChecks | undefined): { text: string; tone: string } {
  const tone = "text-muted";
  if (!item) return { text: "Sin mirar", tone };
  if (!item.allowed) return { text: "Falta un permiso", tone };
  const has = (state: Check["state"]) => item.checks.some((check) => check.state === state);
  if (has("failed")) return { text: "Fallaron", tone: "font-semibold text-err" };
  if (has("running")) return { text: "Comprobando…", tone };
  if (has("stopped")) return { text: "No terminaron", tone: "text-warn" };
  return item.checks.length > 0
    ? { text: "Pasaron", tone: "text-ok" }
    : { text: "Sin comprobaciones", tone };
}

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "este proyecto ya no existe o no tiene repositorio",
  server: "GitHub no respondió; prueba en unos minutos",
};

const LINK = "text-accent underline";

const IN_LINE = "flex w-full flex-wrap items-center gap-x-3 gap-y-2 text-xs";
const STACKED = "flex flex-wrap gap-x-3 gap-y-2 text-sm [&>[role=status]]:w-full";

/** Solo para un proyecto con un repositorio que podemos leer y una API que lee las comprobaciones. */
export function ChecksStatus({
  client,
  workspaceId,
  project,
  checks,
  canRequest,
  canApprove,
  stacked = false,
}: {
  /** En una columna estrecha: una cosa por línea. */
  stacked?: boolean;
  client: ApiClient;
  workspaceId: string;
  /** `name` es para quien usa un lector de pantalla. */
  project: { id: string; name: string };
  checks: ChecksResource;
  /** Dueños y editores. */
  canRequest: boolean;
  /** Dueños: quien conecta los repositorios. */
  canApprove: boolean;
}) {
  const { busy, error, run } = useAction();
  const item = checks.of(project.id);
  const summary = item && summarizeChecks(item);
  const url = safeUrl(summary?.url);
  const update = async () => {
    await run(() => client.updateChecks(workspaceId, project.id));
    await checks.reload();
  };
  return (
    <div className={stacked ? STACKED : IN_LINE}>
      <span role="status" className="min-w-0 break-words">
        <span className={summary?.tone ?? "text-muted"}>
          {summary?.text ?? "Todavía no se han mirado las comprobaciones de GitHub."}
        </span>
        {item && <span className="text-muted"> Mirado: {TIME.format(item.checkedAt)}</span>}
      </span>
      {url && (
        <a href={url} rel="noreferrer" className={LINK}>
          Ver en GitHub
        </a>
      )}
      {item?.allowed === false && canApprove && (
        <a href="https://github.com/settings/installations" rel="noreferrer" className={LINK}>
          Aprobar en GitHub
        </a>
      )}
      {canRequest && (
        <button
          type="button"
          className={SMALL}
          disabled={busy}
          aria-label={`Actualizar comprobaciones: ${project.name}`}
          onClick={() => void update()}
        >
          Actualizar comprobaciones
        </button>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </div>
  );
}

/** Arriba del mapa. Nada si el proyecto no tiene comprobaciones leídas: puede no tener repositorio. */
export function ProjectChecksNotice(props: {
  client: ApiClient;
  workspaceId: string;
  project: { id: string; name: string };
  canRequest: boolean;
  canApprove: boolean;
}) {
  const checks = useChecks(props.client, props.workspaceId);
  if (checks.of(props.project.id) === undefined) return null;
  return (
    <div className="mb-4">
      <ChecksStatus {...props} checks={checks} />
    </div>
  );
}
