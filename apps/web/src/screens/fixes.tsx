/**
 * Arreglar un problema del informe (ADR-061): se confirma qué cambia y qué hay que probar, la API lo
 * prepara y abre un PR, y aquí se sigue hasta que alguien lo acepta en GitHub.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { OpenedMap } from "../App.tsx";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { Fix, FixError, FixPlace } from "../api/parse.ts";
import { ErrorText, PRIMARY, SECONDARY, SMALL, useAction } from "../components/ui.tsx";
import type { ReportFix } from "@infra-map/graph-schema/report-cards";
import type { ReportProblem } from "../graph/report.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { IDLE_POLL_MS, POLL_MS, TIME, usePolling } from "./analysis.tsx";
import { summarizeChecks } from "./checks.tsx";
import { Inactive, LINK, type ProposeOptions } from "./proposals.tsx";

/** Qué pintar en cada problema del informe; nada si la API no arregla avisos. */
export function useFixes({
  client,
  workspaceId,
  projectId,
  editing,
  canPropose,
  activateLink,
  connected,
}: ProposeOptions) {
  const [data, setData] = useState<{ enabled: boolean; items: Fix[] }>({
    enabled: false,
    items: [],
  });
  const reload = useCallback(async () => {
    const result = await client.fixes(workspaceId);
    // Si falla, se queda lo último que se supo y se vuelve a preguntar.
    if (result.ok) setData(result.value);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void reload();
  }, [reload]);

  const fixes = data.items.filter((item) => item.projectId === projectId);
  const isPreparing = fixes.some((item) => item.state === "preparing");
  usePolling(
    useCallback(() => void reload(), [reload]),
    isPreparing ? POLL_MS : IDLE_POLL_MS,
  );
  // Quien solo mira ve lo último que se supo.
  const follows = canPropose && fixes.some((item) => item.state === "open");
  const check = useCallback(async () => {
    if (!follows) return;
    await client.refreshFixes(workspaceId, projectId);
    await reload();
  }, [client, workspaceId, projectId, follows, reload]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void check();
  }, [check]);
  usePolling(
    useCallback(() => void check(), [check]),
    IDLE_POLL_MS,
  );

  if (!data.enabled || !connected) return undefined;

  return ({ analysisId, generatedAt }: OpenedMap, problem: ReportProblem): ReactNode => {
    if (problem.fix === undefined) return null;
    const { ruleId } = problem.fix;
    const last = fixes.find((item) => item.ruleId === ruleId);
    // En un mapa posterior, un arreglo aceptado ya no dice nada: si el problema sigue, es otro.
    const isOver = last?.state === "merged" && last.checkedAt < generatedAt;
    const current = isOver ? undefined : last;
    // Aceptado, falta el mapa nuevo: pedirlo otra vez no arreglaría nada.
    const isPending =
      current !== undefined && ["preparing", "open", "merged"].includes(current.state);
    return (
      <>
        {current && (
          <FixStatus
            fix={current}
            onUpdate={
              canPropose
                ? async () => {
                    const result = await client.refreshFixes(workspaceId, projectId);
                    await reload();
                    return result;
                  }
                : undefined
            }
          />
        )}
        {canPropose && !isPending && (
          <ProposeFix
            problem={problem}
            fix={problem.fix}
            again={current !== undefined}
            blocked={
              editing.data.projects.includes(projectId) ? undefined : (
                <Inactive activateLink={activateLink} />
              )
            }
            onSend={async () => {
              const result = await client.startFix(workspaceId, projectId, { analysisId, ruleId });
              // Al fallar también: puede que ya no haya permiso o que otra persona lo haya pedido.
              await Promise.all([reload(), editing.reload()]);
              return result;
            }}
          />
        )}
      </>
    );
  };
}

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "este mapa ya no es el último, o el repositorio ya no está conectado",
  map_outdated:
    "el código cambió después de hacer este mapa; vuelve a intentarlo cuando se actualice",
  proposal_open: "este problema ya tiene un arreglo sin terminar",
  server: "GitHub no respondió; prueba en unos minutos",
};

function ProposeFix({
  problem: { title, places, placeCount },
  fix: { change, test },
  again,
  blocked,
  onSend,
}: {
  problem: ReportProblem;
  fix: ReportFix;
  /** Si ya se intentó. */
  again: boolean;
  /** Por qué ahora no se puede, si no se puede. */
  blocked: ReactNode;
  onSend: () => ReturnType<ApiClient["startFix"]>;
}) {
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useAction();
  const label = again ? "Proponer otra vez" : "Proponer arreglo";
  if (!open) {
    return (
      <button
        type="button"
        className={`${again ? SECONDARY : PRIMARY} self-start`}
        aria-label={`${label}: ${title}`}
        onClick={() => setOpen(true)}
      >
        {label}
      </button>
    );
  }
  if (blocked !== undefined) {
    return (
      <p role="status" className="rounded-lg border border-line p-3">
        {blocked}
      </p>
    );
  }
  const paths = [...new Set(places.flatMap(({ path }) => path ?? []))];
  return (
    <section
      aria-label="Confirmar el arreglo"
      className="flex flex-col gap-3 rounded-lg border border-accent p-3"
    >
      <p>
        <strong className="font-semibold">Qué cambia: </strong>
        {change}
      </p>
      <div className="flex flex-col gap-1">
        <h4 className="font-semibold">En qué archivos</h4>
        <ul className="flex flex-col gap-1 font-mono text-xs break-all">
          {paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {placeCount > places.length && "Y puede que en alguno más. "}
          Si algún lugar no se puede arreglar solo, te diremos cuál.
        </p>
      </div>
      <p>
        <strong className="font-semibold">Qué probar antes de aceptarlo: </strong>
        {test}
      </p>
      <p className="text-xs text-muted">
        Se abre una propuesta (un PR) en GitHub. Tu código no cambia hasta que alguien la acepte.
        Infra Map no prueba la aplicación.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          autoFocus
          className={PRIMARY}
          disabled={busy}
          onClick={() => void run(onSend).then((sent) => sent && setOpen(false))}
        >
          {busy ? "Empezando…" : "Sí, proponerlo"}
        </button>
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => setOpen(false)}>
          Cancelar
        </button>
      </div>
      <ErrorText error={error} messages={ERRORS} />
    </section>
  );
}

const STATES: Record<Exclude<Fix["state"], "failed">, string> = {
  preparing: "Preparando el arreglo… Suele tardar menos de un minuto.",
  open: "Arreglo pendiente de aceptar en GitHub.",
  merged: "El arreglo se aceptó. El problema se irá del informe cuando se actualice el mapa.",
  closed: "El arreglo se cerró sin aceptarlo: el código sigue igual.",
};

const FAILURES: Record<FixError, string> = {
  editing_disabled: "GitHub ya no nos da permiso para proponer cambios en este repositorio.",
  github: "No se pudo proponer el arreglo: GitHub no respondió. Prueba en unos minutos.",
  nothing_to_fix: "Este problema no se puede arreglar solo: hay que hacerlo a mano.",
  timeout: "No se pudo preparar el arreglo a tiempo. Prueba otra vez.",
  internal: "No se pudo preparar el arreglo. Prueba más tarde.",
};

function FixStatus({
  fix: { state, error, url: link, fixed, pending, checks, author, checkedAt },
  onUpdate,
}: {
  fix: Fix;
  onUpdate: (() => ReturnType<ApiClient["refreshFixes"]>) | undefined;
}) {
  const action = useAction();
  const isOpen = state === "open";
  const url = safeUrl(link);
  // Sin comprobaciones no se dice nada: puede que aún no hayan empezado.
  const summary =
    isOpen && checks.length > 0 ? summarizeChecks({ allowed: true, checks }) : undefined;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span role="status" className="min-w-0 break-words">
          {state === "failed" ? FAILURES[error ?? "internal"] : STATES[state]}
          {isOpen && (
            <>
              {author !== undefined && ` Lo pidió ${author}.`}{" "}
              {summary && <span className={summary.tone}>{summary.text} </span>}
              <span className="text-xs text-muted">Mirado: {TIME.format(checkedAt)}</span>
            </>
          )}
        </span>
        {url && (
          <a href={url} rel="noreferrer" className={LINK}>
            {isOpen ? "Revisar en GitHub" : "Ver en GitHub"}
          </a>
        )}
        {isOpen && onUpdate && (
          <button
            type="button"
            className={SMALL}
            disabled={action.busy}
            onClick={() => void action.run(onUpdate)}
          >
            Actualizar el arreglo
          </button>
        )}
      </div>
      {isOpen && <FixPlaces title="Arregla" places={fixed} />}
      {(isOpen || state === "merged") && (
        <FixPlaces title="Queda por arreglar a mano" places={pending} />
      )}
      <ErrorText error={action.error} messages={ERRORS} />
    </div>
  );
}

function FixPlaces({ title, places }: { title: string; places: readonly FixPlace[] }) {
  if (places.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-xs">
      <h4 className="font-semibold">{title}</h4>
      <ul className="flex flex-col gap-1 font-mono break-all text-muted">
        {places.map(({ path, lines }) => (
          <li key={path}>{lines.length === 0 ? path : `${path}:${lines.join(", ")}`}</li>
        ))}
      </ul>
    </div>
  );
}
