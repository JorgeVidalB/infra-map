/**
 * Corregir el mapa (ADR-060): cambiar el nombre o la descripción de una pieza, u ocultarla. Los cambios se
 * juntan aquí y salen en una sola propuesta (un PR), que el cliente acepta en GitHub.
 *
 * Hasta proponerlos solo viven en esta pantalla. Las reglas del texto las comprueba la API.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type { ApiClient, MapEdit } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { Editing, Proposal } from "../api/parse.ts";
import { plural } from "../components/plural.ts";
import { ErrorText, Field, INPUT, PRIMARY, SMALL, useAction } from "../components/ui.tsx";
import type { NodeDetail } from "../graph/detail.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { IDLE_POLL_MS, TIME, usePolling } from "./analysis.tsx";
import { summarizeChecks } from "./checks.tsx";

/** Los límites de `.infra-map.yaml`. */
const NAME_MAX = 200;
const DESCRIPTION_MAX = 2000;
/** Piezas por propuesta: el máximo de la API. */
const EDITS_MAX = 50;
/** La pieza del sistema toma su nombre del proyecto y no se puede ocultar. */
const SYSTEM_ID = "system";

export const LINK = "text-accent underline";

/** Lo que se quiere cambiar de una pieza, con lo que decía antes. */
interface Draft {
  id: string;
  before: { name: string; description: string };
  hide: boolean;
  /** Solo lo que cambia. */
  name?: string;
  description?: string;
}

const toEdit = ({ id, hide, name, description }: Draft): MapEdit =>
  hide ? { id, hide } : { id, name, description };

export interface EditingResource {
  data: Editing;
  reload: () => Promise<void>;
}

/** Lo que necesita una pantalla para proponer cambios en un proyecto (ADR-060 y ADR-061). */
export interface ProposeOptions {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
  /** Dónde se puede proponer. */
  editing: EditingResource;
  /** Dueños y editores. */
  canPropose: boolean;
  /** Dónde lo activa un dueño; nada para los demás. */
  activateLink: ReactNode;
  /** Si el proyecto tiene un repositorio que podemos leer. */
  connected: boolean;
  /** La tarea para la que se prepara el cambio (ADR-064), y a quién avisar cuando ya está propuesto. */
  /** Hay un mapa más nuevo que el abierto: ya se avisa, y no se dice que está por llegar. */
  hasNewMap: boolean;
  task: { id: string | undefined; onProposed: () => Promise<void> };
}

const OFF: Editing = { enabled: false, projects: [], items: [] };

/** Dónde se puede proponer en un workspace y sus últimas propuestas. */
export function useEditing(client: ApiClient, workspaceId: string): EditingResource {
  const [data, setData] = useState(OFF);
  const reload = useCallback(async () => {
    const result = await client.editing(workspaceId);
    // Si falla, se queda lo último que se supo.
    if (result.ok) setData(result.value);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void reload();
  }, [reload]);
  return { data, reload };
}

const isPending = (proposal: Proposal | undefined) =>
  proposal?.state === "open" || proposal?.state === "creating";

/** Los cambios de un proyecto: qué pintar en la ficha de una pieza y bajo la cabecera del mapa. */
export function useMapEditor({
  client,
  workspaceId,
  projectId,
  editing: { data, reload },
  canPropose,
  activateLink,
  connected,
  hasNewMap,
  task,
}: ProposeOptions) {
  const [drafts, setDrafts] = useState<readonly Draft[]>([]);
  const proposal = data.items.find((item) => item.projectId === projectId);
  // El final de una propuesta solo interesa a quien la vio abierta.
  const [watched, setWatched] = useState(false);
  if (isPending(proposal) && !watched) setWatched(true);

  const isOpen = proposal?.state === "open";
  const check = useCallback(async () => {
    // Quien solo mira ve lo último que se supo.
    if (isOpen && canPropose) await client.refreshProposal(workspaceId, projectId);
    await reload();
  }, [client, workspaceId, projectId, canPropose, isOpen, reload]);
  // Al abrir el proyecto y mientras siga abierta.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    if (isOpen) void check();
  }, [isOpen, check]);
  usePolling(
    useCallback(() => void check(), [check]),
    IDLE_POLL_MS,
  );

  if (!data.enabled || !connected) return undefined;

  const save = (draft: Draft) =>
    setDrafts((list) => [...list.filter((item) => item.id !== draft.id), draft]);
  const remove = (id: string) => setDrafts((list) => list.filter((item) => item.id !== id));

  return {
    /** Al abrir un mapa nuevo, el final de la propuesta anterior ya no dice nada. */
    forget: () => setWatched(false),
    renderEdit: (detail: NodeDetail) =>
      canPropose && (
        <EditNode
          // Un formulario por pieza; al guardar o quitar su cambio, empieza de nuevo.
          key={`${detail.id}/${drafts.some((item) => item.id === detail.id)}`}
          detail={detail}
          draft={drafts.find((item) => item.id === detail.id)}
          blocked={
            isPending(proposal) ? (
              "Este proyecto ya tiene una propuesta. Podrás hacer otra cuando se acepte o se cierre."
            ) : !data.projects.includes(projectId) ? (
              <Inactive activateLink={activateLink} />
            ) : drafts.length >= EDITS_MAX ? (
              `Una propuesta admite ${EDITS_MAX} piezas. Propón estas primero.`
            ) : undefined
          }
          onSave={save}
          onRemove={() => remove(detail.id)}
        />
      ),
    renderSummary: (analysisId: string) => (
      <div className="mx-5 mb-3 flex flex-col gap-3 empty:hidden">
        {proposal && (isPending(proposal) || watched) && (
          <ProposalStatus
            client={client}
            workspaceId={workspaceId}
            proposal={proposal}
            canPropose={canPropose}
            hasNewMap={hasNewMap}
            reload={reload}
          />
        )}
        {drafts.length > 0 && (
          <Drafts
            drafts={drafts}
            onRemove={remove}
            onSend={async () => {
              const result = await client.propose(workspaceId, projectId, {
                analysisId,
                edits: drafts.map(toEdit),
                taskId: task.id,
              });
              await reload();
              if (result.ok) {
                setDrafts([]);
                await task.onProposed();
              }
              return result;
            }}
          />
        )}
      </div>
    ),
  };
}

export function Inactive({ activateLink }: { activateLink: ReactNode }) {
  return (
    <>
      Para proponer cambios hace falta un permiso aparte en GitHub.{" "}
      {activateLink ?? "Pide a un dueño del workspace que lo active."}
    </>
  );
}

function EditNode({
  detail,
  draft,
  blocked,
  onSave,
  onRemove,
}: {
  detail: NodeDetail;
  draft: Draft | undefined;
  /** Por qué ahora no se puede, si no se puede. */
  blocked: ReactNode;
  onSave: (draft: Draft) => void;
  onRemove: () => void;
}) {
  const before = { name: detail.name, description: detail.description ?? "" };
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(before.name);
  const [description, setDescription] = useState(before.description);
  const [hide, setHide] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const isSystem = detail.id === SYSTEM_ID;

  if (draft) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {draft.hide ? "Se ocultará" : "Cambio sin proponer"}
        <button type="button" className={SMALL} onClick={onRemove}>
          Deshacer
        </button>
      </p>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        className={`${SMALL} self-start`}
        aria-label={`Editar ${detail.name}`}
        onClick={() => setOpen(true)}
      >
        Editar
      </button>
    );
  }
  if (blocked !== undefined) {
    return (
      <p role="status" className="rounded-lg border border-line p-3 text-sm">
        {blocked}
      </p>
    );
  }

  const save = () => {
    const [newName, newDescription] = [name.trim(), description.trim()];
    if (hide) {
      onSave({ id: detail.id, before, hide });
      return;
    }
    if (newName === "") setProblem("Escribe un nombre.");
    else if (newDescription === "" && before.description !== "") {
      setProblem("La descripción se puede cambiar, pero no dejar vacía.");
    } else if (newName === before.name && newDescription === before.description) {
      setProblem("No has cambiado nada.");
    } else {
      onSave({
        id: detail.id,
        before,
        hide,
        ...(newName === before.name ? {} : { name: newName }),
        ...(newDescription === before.description ? {} : { description: newDescription }),
      });
    }
  };

  return (
    <form
      aria-label={`Editar ${detail.name}`}
      className="flex flex-col gap-3 rounded-lg border border-line p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {!isSystem && (
        <Field label="Nombre">
          <input
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            disabled={hide}
            onChange={(event) => setName(event.target.value)}
            className={INPUT}
          />
        </Field>
      )}
      <Field label="Descripción">
        <textarea
          rows={3}
          value={description}
          maxLength={DESCRIPTION_MAX}
          disabled={hide}
          onChange={(event) => setDescription(event.target.value)}
          className={INPUT}
        />
      </Field>
      {!isSystem && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={hide}
            onChange={(event) => setHide(event.target.checked)}
          />
          Ocultar del mapa{detail.hasChildren && ", con todo lo que tiene dentro"}
        </label>
      )}
      {problem !== undefined && (
        <p role="alert" className="text-sm text-err">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={SMALL}>
          Guardar cambio
        </button>
        <button type="button" className={SMALL} onClick={() => setOpen(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Change({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <span className="block break-words whitespace-pre-line">
      <span className="text-muted">{label}: </span>
      {before !== "" && (
        <>
          <del className="text-muted">{before}</del>{" "}
        </>
      )}
      <ins className="no-underline">{after}</ins>
    </span>
  );
}

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "este proyecto ya no tiene un repositorio que podamos leer",
  server: "GitHub no respondió, y no se ha propuesto nada; prueba en unos minutos",
};

function Drafts({
  drafts,
  onRemove,
  onSend,
}: {
  drafts: readonly Draft[];
  onRemove: (id: string) => void;
  onSend: () => ReturnType<ApiClient["propose"]>;
}) {
  const { busy, error, run } = useAction();
  const title = useId();
  return (
    <section
      aria-labelledby={title}
      className="flex max-h-72 flex-col gap-3 overflow-y-auto rounded-lg border border-accent p-3 text-sm"
    >
      <h2 id={title} className="font-medium">
        {plural(drafts.length, "cambio", "cambios")} sin proponer
      </h2>
      <ul className="flex flex-col gap-2">
        {drafts.map((draft) => (
          <li key={draft.id} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="font-medium break-words">{draft.before.name}</span>
              {draft.hide && <span className="block">Se oculta del mapa.</span>}
              {draft.name !== undefined && (
                <Change label="Nombre" before={draft.before.name} after={draft.name} />
              )}
              {draft.description !== undefined && (
                <Change
                  label="Descripción"
                  before={draft.before.description}
                  after={draft.description}
                />
              )}
            </span>
            <button
              type="button"
              className={SMALL}
              disabled={busy}
              aria-label={`Quitar el cambio de ${draft.before.name}`}
              onClick={() => onRemove(draft.id)}
            >
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void run(onSend)}>
          {busy ? "Proponiendo…" : "Proponer cambio"}
        </button>
        <span className="min-w-0 flex-1 text-xs text-muted">
          Se abre una propuesta (un PR) en GitHub. Tu código no se toca, y el mapa cambia cuando
          alguien la acepte.
        </span>
      </div>
      <ErrorText error={error} messages={ERRORS} />
    </section>
  );
}

const STATES: Record<Proposal["state"], string> = {
  creating: "Creando la propuesta en GitHub…",
  open: "Propuesta pendiente de aceptar en GitHub",
  merged: "La propuesta se aceptó.",
  closed: "La propuesta se cerró sin aceptarla: el mapa sigue igual.",
};

function ProposalStatus({
  client,
  workspaceId,
  proposal,
  canPropose,
  hasNewMap,
  reload,
}: {
  client: ApiClient;
  workspaceId: string;
  proposal: Proposal;
  canPropose: boolean;
  hasNewMap: boolean;
  reload: () => Promise<void>;
}) {
  const { busy, error, run } = useAction();
  const isOpen = proposal.state === "open";
  const url = safeUrl(proposal.url);
  // Sin comprobaciones no se dice nada: puede que aún no hayan empezado.
  const checks =
    isOpen && proposal.checks.length > 0
      ? summarizeChecks({ allowed: true, checks: proposal.checks })
      : undefined;
  const update = async () => {
    await run(() => client.refreshProposal(workspaceId, proposal.projectId));
    await reload();
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2 text-sm">
      <span role="status" className="min-w-0 break-words">
        {STATES[proposal.state]}
        {proposal.state === "merged" &&
          !hasNewMap &&
          " En unos minutos habrá un mapa nuevo y te avisaremos aquí."}
        {isOpen && (
          <>
            {`: ${plural(proposal.changes, "cambio", "cambios")}`}
            {proposal.author !== undefined && ` de ${proposal.author}`}.{" "}
            {checks && <span className={checks.tone}>{checks.text} </span>}
            <span className="text-xs text-muted">Mirado: {TIME.format(proposal.checkedAt)}</span>
          </>
        )}
      </span>
      {url && (
        <a href={url} rel="noreferrer" className={LINK}>
          {isOpen ? "Revisar en GitHub" : "Ver en GitHub"}
        </a>
      )}
      {isOpen && canPropose && (
        <button type="button" className={SMALL} disabled={busy} onClick={() => void update()}>
          Actualizar la propuesta
        </button>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </div>
  );
}
