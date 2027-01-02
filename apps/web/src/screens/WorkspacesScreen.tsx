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
            <table className="w-full text-left text-sm">
              <thead className="bg-sunken text-xs text-muted max-lg:sr-only lg:sticky lg:top-0 lg:z-1">
                <tr>
                  {COLUMNS.map((name) => (
                    <th key={name} scope="col" className="px-5 py-2.5 font-semibold">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {/* Los que tienen algo urgente, primero; a igualdad, por nombre, como llegan. */}
                {workspaces
                  .toSorted((a, b) => Number(isCalm(a)) - Number(isCalm(b)))
                  .map((workspace) => (
                    <WorkspaceRow
                      key={workspace.id}
                      link={renderLink(workspace, workspace.name)}
                      role={workspace.role}
                      summary={summaries.get(workspace.id)}
                    />
                  ))}
              </tbody>
            </table>
          </Rows>
        )}
      </Panel>
    </>
  );
}

const COLUMNS = ["Cliente", "Estado", "Proyectos", "Urgentes", "Tareas sin cerrar", "Tu rol"];
const CELL = "px-5 py-3.5";

/** Toda la fila abre el cliente. En pantallas estrechas las cifras van en una línea, bajo el nombre. */
function WorkspaceRow({
  link,
  role,
  summary,
}: {
  link: ReactNode;
  role: Workspace["role"];
  summary: WorkspaceSummary | undefined;
}) {
  const isUrgent = (summary?.urgentCount ?? 0) > 0;
  const number = (value: number | undefined, tone = "") => (
    <td className={`${CELL} max-lg:hidden ${value ? tone : "text-muted"}`}>{value ?? "—"}</td>
  );
  return (
    <tr className="relative hover:bg-sunken max-lg:flex max-lg:flex-col max-lg:gap-1 max-lg:px-5 max-lg:py-3.5 max-lg:*:p-0">
      <th scope="row" className={`${CELL} text-base font-semibold wrap-anywhere`}>
        {link}
      </th>
      <td className={CELL}>
        <span className="flex items-baseline gap-2">
          <span
            aria-hidden="true"
            className={`size-2.5 shrink-0 rounded-full ${isUrgent ? "bg-err" : "bg-muted/40"}`}
          />
          {!summary
            ? "—"
            : isUrgent
              ? "Urgente"
              : summary.projectCount === 0
                ? "Sin proyectos"
                : "Sin urgencias"}
        </span>
        {summary && summary.projectCount > 0 && (
          <span className="mt-1 block text-muted lg:hidden">{summaryText(summary)}</span>
        )}
      </td>
      {number(summary?.projectCount)}
      {number(summary?.urgentCount, "font-semibold text-err")}
      {number(summary?.openTasks)}
      <td className={`${CELL} text-muted`}>{ROLE_NAMES[role]}</td>
    </tr>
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
