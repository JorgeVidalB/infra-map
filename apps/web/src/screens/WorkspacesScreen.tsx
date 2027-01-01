/** Los clientes, cada uno con su workspace (ADR-065): cómo va cada uno, lo urgente primero, y crear otro. */
import { useCallback, type FormEvent, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Workspace, WorkspaceSummary } from "../api/parse.ts";
import {
  ErrorText,
  Field,
  INPUT,
  Panel,
  PRIMARY,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { count } from "../graph/health.ts";
import { ROLE_NAMES } from "./roles.ts";

export const WORKSPACE_NAME_MAX = 100;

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
  renderLink,
  onCreated,
}: {
  client: ApiClient;
  workspaces: Workspace[];
  canCreate: boolean;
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
  return (
    <>
      <Panel title="Clientes">
        {workspaces.length === 0 ? (
          <p className="text-sm text-muted">
            Todavía no tienes clientes.{" "}
            {canCreate
              ? "Crea el primero aquí abajo."
              : "Pide una invitación a quien lleve tu proyecto."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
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
        )}
      </Panel>
      {canCreate && <NewWorkspace client={client} onCreated={onCreated} />}
    </>
  );
}

function NewWorkspace({
  client,
  onCreated,
}: {
  client: ApiClient;
  onCreated: (workspaceId: string) => void;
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
            required
            maxLength={WORKSPACE_NAME_MAX}
            autoComplete="off"
            className={INPUT}
          />
        </Field>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Crear
        </button>
      </form>
      <ErrorText error={error} messages={{ bad_response: "revisa el nombre" }} />
    </Panel>
  );
}
