/** Los clientes, cada uno con su workspace (ADR-065): cómo va cada uno, lo urgente primero, y crear otro. */
import { useCallback, type FormEvent, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Workspace, WorkspaceSummary } from "../api/parse.ts";
import { Rows } from "../components/Rows.tsx";
import {
  ErrorText,
  Field,
  INPUT,
  PageHeader,
  Panel,
  PRIMARY,
  SECONDARY,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { count } from "../graph/health.ts";
import { ROLE_NAMES } from "./roles.ts";

export const WORKSPACE_NAME_MAX = 100;
/** Abre la pantalla con el formulario de un cliente nuevo (`/w#nuevo`). */
export const NEW_CLIENT_HASH = "nuevo";

export function summaryText({ projectCount, urgentCount, openTasks }: WorkspaceSummary): string {
  if (projectCount === 0) return "Sin proyectos";
  return [
    count(projectCount, "proyecto", "proyectos"),
    ...(urgentCount === 0 ? [] : [count(urgentCount, "proyecto urgente", "proyectos urgentes")]),
    ...(openTasks === 0 ? [] : [count(openTasks, "tarea sin cerrar", "tareas sin cerrar")]),
  ].join(" · ");
}

export function WorkspacesScreen({
  client,
  workspaces,
  canCreate,
  isCreating,
  onCreatingChange,
  renderLink,
  onCreated,
}: {
  client: ApiClient;
  workspaces: Workspace[];
  canCreate: boolean;
  /** Si se ve el formulario de un cliente nuevo: lo dice la dirección, para abrirlo también desde el menú. */
  isCreating: boolean;
  onCreatingChange: (isCreating: boolean) => void;
  renderLink: (workspace: Workspace, content: ReactNode) => ReactNode;
  onCreated: (workspaceId: string) => void;
}) {
  const load = useCallback(() => client.workspaceSummaries(), [client]);
  // Si falla, la lista sale igual: solo falta cómo va cada uno.
  const { result } = useResource(load);
  const summaries = new Map(
    result?.ok ? result.value.map((summary) => [summary.workspaceId, summary]) : [],
  );
  const isCalm = ({ id }: Workspace) => (summaries.get(id)?.urgentCount ?? 0) === 0;
  const isEmpty = workspaces.length === 0;
  return (
    <>
      <PageHeader
        title="Clientes"
        text="Cada cliente con sus proyectos. Nadie ve los de otro."
        actions={
          canCreate &&
          !isCreating &&
          !isEmpty && (
            <button type="button" className={PRIMARY} onClick={() => onCreatingChange(true)}>
              Nuevo cliente
            </button>
          )
        }
      />
      {canCreate && (isCreating || isEmpty) && (
        <NewWorkspace
          client={client}
          onCreated={onCreated}
          onCancel={isEmpty ? undefined : () => onCreatingChange(false)}
        />
      )}
      <Panel title="Tus clientes" text="Primero, los que tienen algo urgente." flush>
        {isEmpty ? (
          <p className="p-5 text-sm text-muted">
            Todavía no tienes clientes.{" "}
            {canCreate
              ? "Crea el primero aquí arriba."
              : "Pide una invitación a quien lleve tu proyecto."}
          </p>
        ) : (
          <Rows>
            <ul className="divide-y divide-line">
              {/* Los que tienen algo urgente, primero; a igualdad, por nombre, como llegan. */}
              {workspaces
                .toSorted((a, b) => Number(isCalm(a)) - Number(isCalm(b)))
                .map((workspace) => {
                  const summary = summaries.get(workspace.id);
                  return (
                    <li key={workspace.id}>
                      {renderLink(
                        workspace,
                        <>
                          <span className="font-medium break-words">{workspace.name}</span>
                          {summary && (
                            <span className="flex items-center gap-2 text-sm">
                              {!isCalm(workspace) && (
                                <span
                                  aria-hidden="true"
                                  className="size-2.5 shrink-0 rounded-full bg-err"
                                />
                              )}
                              {summaryText(summary)}
                            </span>
                          )}
                          <span className="block text-xs text-muted">
                            {ROLE_NAMES[workspace.role]}
                          </span>
                        </>,
                      )}
                    </li>
                  );
                })}
            </ul>
          </Rows>
        )}
      </Panel>
    </>
  );
}

function NewWorkspace({
  client,
  onCreated,
  onCancel,
}: {
  client: ApiClient;
  onCreated: (workspaceId: string) => void;
  onCancel: (() => void) | undefined;
}) {
  const { busy, error, run } = useAction();
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (name === "") return;
    const id = await run(() => client.createWorkspace(name));
    if (id !== undefined) onCreated(id);
  };
  return (
    <Panel title="Nuevo cliente">
      <p className="text-sm text-muted">
        Nadie ve los proyectos de otro cliente, y podrás entregárselos todos juntos.
      </p>
      <form onSubmit={(event) => void create(event)} className="flex flex-wrap items-end gap-3">
        <Field label="Nombre del cliente">
          <input
            name="name"
            autoFocus
            required
            maxLength={WORKSPACE_NAME_MAX}
            autoComplete="off"
            className={INPUT}
          />
        </Field>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Crear
        </button>
        {onCancel && (
          <button type="button" className={SECONDARY} disabled={busy} onClick={onCancel}>
            Cancelar
          </button>
        )}
      </form>
      <ErrorText error={error} messages={{ bad_response: "revisa el nombre" }} />
    </Panel>
  );
}
