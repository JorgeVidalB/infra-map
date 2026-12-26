/**
 * Las tareas de un proyecto (ADR-064): pedidos del cliente y problemas del informe, con las piezas del mapa a
 * las que afectan. Se crean desde su pestaña, desde un problema o desde la ficha de una pieza.
 *
 * El texto lo escriben personas a partir de mensajes ajenos: se pinta siempre como texto.
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { RemoteTasks, TaskMap } from "../App.tsx";
import type { ApiErrorCode, ApiResult } from "../api/errors.ts";
import {
  isOpenTask,
  TASK_PRIORITIES,
  TASK_STATES,
  type Member,
  type NewTask,
  type Task,
  type TaskFields,
  type TaskState,
} from "../api/parse.ts";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  PRIMARY,
  SECONDARY,
  SMALL,
  useAction,
} from "../components/ui.tsx";
import { viewOf, type MapNodes } from "../graph/map-nodes.ts";
import {
  cleanDetail,
  EMPTY_TASK,
  TASK_DETAIL_MAX,
  TASK_PIECES_MAX,
  TASK_TITLE_MAX,
  taskFromProblem,
  taskPiece,
} from "../graph/new-task.ts";
import type { ReportData } from "../graph/report.ts";
import { IDLE_POLL_MS, usePolling } from "./analysis.tsx";
import { Inactive, type ProposeOptions } from "./proposals.tsx";
import { ChangeOptions, PullStatus, WorkingBanner, type ChangeActions } from "./task-change.tsx";

const STATES: Record<TaskState, string> = {
  pending: "Pendiente",
  doing: "En curso",
  review: "Por comprobar",
  done: "Hecha",
  discarded: "Descartada",
};
const PRIORITIES: Record<TaskFields["priority"], { label: string; tone: string }> = {
  high: { label: "Alta", tone: "bg-err-soft text-err" },
  normal: { label: "Normal", tone: "bg-sunken text-muted" },
  low: { label: "Baja", tone: "bg-sunken text-muted" },
};
const KINDS: Record<Task["kind"], string> = {
  request: "Pedido",
  problem: "Problema del informe",
};

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  already_exists: "este problema ya tiene una tarea sin cerrar",
  quota_exceeded: "este proyecto no admite más tareas; borra alguna de las cerradas",
  not_found: "esta tarea o este proyecto ya no existe",
};

/** Una tarea que se está escribiendo. `task`: la que se cambia; sin ella, es nueva. */
interface Draft {
  task: Task | undefined;
  fields: TaskFields;
}

/** Las tareas del proyecto y qué pintar en su pestaña, en cada problema y en cada pieza. */
export function useTasks({
  client,
  workspaceId,
  projectId,
  canPropose: canWrite,
  editing,
  connected,
  activateLink,
}: Omit<ProposeOptions, "task">): RemoteTasks & { change: ProposeOptions["task"] } {
  const [result, setResult] = useState<ApiResult<Task[]> | undefined>(undefined);
  const [members, setMembers] = useState<Member[]>([]);
  // Aquí y no en el formulario: se puede ir al mapa a buscar una pieza sin perder lo escrito.
  const [draft, setDraft] = useState<Draft | undefined>(undefined);

  // La tarea para la que se prepara un cambio en el mapa.
  const [workingId, setWorkingId] = useState<string | undefined>(undefined);

  const reload = useCallback(async () => {
    const next = await client.tasks(workspaceId, projectId);
    // Si falla, se queda lo último que se supo.
    setResult((last) => (next.ok || !last?.ok ? next : last));
  }, [client, workspaceId, projectId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void reload();
  }, [reload]);
  const tasks = result?.ok ? result.value : NO_TASKS;
  // Quien solo mira ve lo último que se supo.
  const follows = canWrite && tasks.some((task) => task.pull?.state === "open");
  const check = useCallback(async () => {
    if (follows) await client.refreshTasks(workspaceId, projectId);
    await reload();
  }, [client, workspaceId, projectId, follows, reload]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    if (follows) void check();
  }, [follows, check]);
  usePolling(
    useCallback(() => void check(), [check]),
    IDLE_POLL_MS,
  );
  useEffect(() => {
    if (!canWrite) return;
    void client.members(workspaceId).then((next) => {
      if (next.ok) setMembers(next.value);
    });
  }, [client, workspaceId, canWrite]);

  // Tras cada cambio se lee la lista, también si falla: puede que otra persona la haya cambiado.
  const save = async <T,>(action: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> => {
    const saved = await action();
    await reload();
    return saved;
  };
  const create = (task: NewTask) => save(() => client.createTask(workspaceId, projectId, task));

  const working = tasks.find((task) => task.id === workingId && isOpenTask(task));
  const canChange = editing.data.enabled && connected;
  const addPiece = (piece: { id: string; name: string }) =>
    setDraft((current) => {
      const { task, fields } = current ?? { task: undefined, fields: EMPTY_TASK };
      const full = fields.pieces.length >= TASK_PIECES_MAX;
      if (full || fields.pieces.some(({ id }) => id === piece.id)) return { task, fields };
      return { task, fields: { ...fields, pieces: [...fields.pieces, taskPiece(piece)] } };
    });

  return {
    items: tasks,
    change: {
      id: working?.id,
      onProposed: async () => {
        setWorkingId(undefined);
        await reload();
      },
    },
    banner: working && (
      <WorkingBanner title={working.title} onStop={() => setWorkingId(undefined)} />
    ),
    render: (map) => (
      <Loaded result={result}>
        {(items) => (
          <TaskScreen
            items={items}
            map={map}
            members={members}
            canWrite={canWrite}
            draft={draft}
            onDraft={setDraft}
            onSave={({ task, fields }) =>
              task === undefined
                ? create({ ...fields, kind: "request", ruleId: null })
                : save(() => client.updateTask(workspaceId, projectId, task.id, fields))
            }
            onState={(id, state) =>
              save(() => client.updateTask(workspaceId, projectId, id, { state }))
            }
            onDelete={(id) => save(() => client.deleteTask(workspaceId, projectId, id))}
            change={{
              inactive:
                canChange && !editing.data.projects.includes(projectId) ? (
                  <Inactive activateLink={activateLink} />
                ) : undefined,
              onStart: canChange ? setWorkingId : undefined,
              onLink: (id, number) =>
                save(() => client.linkPull(workspaceId, projectId, id, number)),
              onUnlink: (id) => save(() => client.unlinkPull(workspaceId, projectId, id)),
            }}
          />
        )}
      </Loaded>
    ),
    renderProblem: (problem, openTasks) => {
      const { ruleId } = problem;
      const task =
        ruleId === undefined
          ? undefined
          : tasks.find((item) => item.ruleId === ruleId && isOpenTask(item));
      if (task === undefined && (!canWrite || !result?.ok)) return null;
      return (
        <ProblemTask
          task={task}
          title={problem.title}
          onOpen={openTasks}
          onCreate={() =>
            create({ ...taskFromProblem(problem), kind: "problem", ruleId: ruleId ?? null })
          }
        />
      );
    },
    renderPiece: ({ id, name }, openTasks) => (
      <PieceTasks
        tasks={tasks.filter((task) => isOpenTask(task) && task.pieces.some((p) => p.id === id))}
        onOpen={openTasks}
        add={
          canWrite && result?.ok === true
            ? {
                label: draft === undefined ? "Nueva tarea aquí" : "Añadir a la tarea que escribes",
                run: () => {
                  addPiece({ id, name });
                  openTasks();
                },
              }
            : undefined
        }
      />
    ),
  };
}

const NO_TASKS: readonly Task[] = [];

function ProblemTask({
  task,
  title,
  onOpen,
  onCreate,
}: {
  task: Task | undefined;
  title: string;
  onOpen: () => void;
  onCreate: () => Promise<ApiResult<Task>>;
}) {
  const { busy, error, run } = useAction();
  // Un problema sin regla no se puede reconocer después en la lista.
  const [created, setCreated] = useState(false);
  if (task !== undefined || created) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-2">
        {task ? `Tiene una tarea: ${STATES[task.state].toLowerCase()}.` : "Tarea creada."}
        <button type="button" className={SMALL} onClick={onOpen}>
          Ver las tareas
        </button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={`${SMALL} self-start`}
        aria-label={`Crear tarea: ${title}`}
        disabled={busy}
        onClick={() =>
          void run(onCreate).then((made) =>
            setCreated(made?.ruleId === undefined && made !== undefined),
          )
        }
      >
        {busy ? "Creando…" : "Crear tarea"}
      </button>
      <ErrorText error={error} messages={ERRORS} />
    </div>
  );
}

function PieceTasks({
  tasks,
  onOpen,
  add,
}: {
  tasks: readonly Task[];
  onOpen: () => void;
  add: { label: string; run: () => void } | undefined;
}) {
  if (tasks.length === 0 && add === undefined) return null;
  return (
    <section aria-label="Tareas de esta pieza" className="flex flex-col gap-2">
      {tasks.length > 0 && (
        <>
          <h4 className="text-xs font-semibold tracking-wide text-muted uppercase">Tareas</h4>
          <ul className="flex flex-col gap-1 text-sm">
            {tasks.map(({ id, title, state }) => (
              <li key={id} className="break-words">
                {title} <span className="text-xs text-muted">· {STATES[state]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {add && (
          <button type="button" className={SMALL} onClick={add.run}>
            {add.label}
          </button>
        )}
        {tasks.length > 0 && (
          <button type="button" className={SMALL} onClick={onOpen}>
            Ver las tareas
          </button>
        )}
      </div>
    </section>
  );
}

const RANK = Object.fromEntries(TASK_PRIORITIES.map((priority, i) => [priority, i]));

/** Las urgentes primero; dentro de cada prioridad, la más nueva. */
const byPriority = (a: Task, b: Task) =>
  (RANK[a.priority] ?? 0) - (RANK[b.priority] ?? 0) ||
  b.createdAt.getTime() - a.createdAt.getTime();

function TaskScreen({
  items,
  map,
  members,
  canWrite,
  draft,
  onDraft,
  onSave,
  onState,
  onDelete,
  change,
}: {
  items: readonly Task[];
  map: TaskMap;
  members: readonly Member[];
  canWrite: boolean;
  draft: Draft | undefined;
  onDraft: (draft: Draft | undefined) => void;
  onSave: (draft: Draft) => Promise<ApiResult<Task>>;
  onState: (id: string, state: TaskState) => Promise<ApiResult<Task>>;
  onDelete: (id: string) => Promise<ApiResult<true>>;
  change: ChangeActions;
}) {
  const open = items.filter(isOpenTask).toSorted(byPriority);
  const closed = items.filter((task) => !isOpenTask(task));
  const row = (task: Task) => (
    <li key={task.id}>
      <TaskItem
        task={task}
        map={map}
        onEdit={
          canWrite && draft === undefined
            ? () =>
                onDraft({
                  task,
                  fields: {
                    title: task.title,
                    detail: task.detail,
                    priority: task.priority,
                    pieces: task.pieces,
                    assigneeId: task.assignee?.userId ?? null,
                  },
                })
            : undefined
        }
        actions={canWrite ? { onState, onDelete, change } : undefined}
      />
    </li>
  );
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 py-2">
      {draft !== undefined ? (
        <TaskForm
          key={draft.task?.id ?? "nueva"}
          draft={draft}
          nodes={map.nodes}
          members={members}
          onChange={(fields) => onDraft({ task: draft.task, fields })}
          onCancel={() => onDraft(undefined)}
          onSave={async (next) => {
            const saved = await onSave(next);
            if (saved.ok) onDraft(undefined);
            return saved;
          }}
        />
      ) : (
        canWrite && (
          <button
            type="button"
            className={`${PRIMARY} self-start`}
            onClick={() => onDraft({ task: undefined, fields: EMPTY_TASK })}
          >
            Nueva tarea
          </button>
        )
      )}
      <section aria-label="Tareas sin cerrar" className="flex flex-col gap-3">
        <h3 className="font-semibold">Sin cerrar ({open.length})</h3>
        {open.length === 0 ? (
          <p className="text-sm text-muted">
            No hay nada pendiente. Apunta aquí lo que te pida tu cliente, o crea una tarea desde un
            problema del informe.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">{open.map(row)}</ul>
        )}
      </section>
      {closed.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">Cerradas ({closed.length})</summary>
          <ul className="mt-3 flex flex-col gap-3">{closed.map(row)}</ul>
        </details>
      )}
    </div>
  );
}

/** Si el informe entero ya no trae el aviso del que salió la tarea. */
function isGone({ ruleId }: Task, report: ReportData): boolean {
  if (ruleId === undefined) return false;
  const complete = report.problems.length === report.problemCount + report.improvementCount;
  return complete && report.problems.every((problem) => problem.ruleId !== ruleId);
}

function TaskItem({
  task,
  map,
  onEdit,
  actions,
}: {
  task: Task;
  map: TaskMap;
  onEdit: (() => void) | undefined;
  actions:
    | {
        onState: (id: string, state: TaskState) => Promise<ApiResult<Task>>;
        onDelete: (id: string) => Promise<ApiResult<true>>;
        change: ChangeActions;
      }
    | undefined;
}) {
  const { nodes, report, onShowNode } = map;
  const { id, title, detail, kind, priority, state, pieces, assignee, author, createdAt } = task;
  const { busy, error, run } = useAction();
  const meta = [
    KINDS[kind],
    assignee ? `Se encarga ${assignee.name}` : "Sin responsable",
    `${formatDate(createdAt)}${author === undefined ? "" : `, de ${author}`}`,
  ];
  return (
    <article
      aria-label={title}
      className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-4 text-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <h4 className="font-medium break-words">{title}</h4>
          <p className="text-xs break-words text-muted">
            <span className={`mr-1 rounded-md px-2 py-0.5 ${PRIORITIES[priority].tone}`}>
              Prioridad {PRIORITIES[priority].label.toLowerCase()}
            </span>
            {meta.join(" · ")}
          </p>
        </div>
        {actions ? (
          <select
            aria-label={`Estado de ${title}`}
            className={INPUT}
            value={state}
            disabled={busy}
            onChange={(event) => {
              const next = TASK_STATES.find((value) => value === event.target.value);
              if (next) void run(() => actions.onState(id, next));
            }}
          >
            {TASK_STATES.map((value) => (
              <option key={value} value={value}>
                {STATES[value]}
              </option>
            ))}
          </select>
        ) : (
          <span className="rounded-md bg-sunken px-2 py-0.5 text-xs">{STATES[state]}</span>
        )}
      </div>
      {isOpenTask(task) && isGone(task, report) && (
        <p className="rounded-lg bg-ok-soft px-3 py-2 text-ok">
          Este problema ya no sale en el informe. Comprueba que todo funciona y cierra la tarea.
        </p>
      )}
      {detail !== "" && (
        <p className="max-h-60 overflow-y-auto break-words whitespace-pre-wrap">{detail}</p>
      )}
      {pieces.length > 0 && (
        <ul aria-label="Piezas afectadas" className="flex flex-wrap gap-2">
          {pieces.map((piece) => {
            const node = nodes.items.find((item) => item.id === piece.id);
            return (
              <li key={piece.id} className="max-w-full">
                {node ? (
                  <button
                    type="button"
                    title={node.path}
                    aria-label={`Ver en el mapa: ${node.name}`}
                    className={`${SMALL} max-w-full break-words`}
                    onClick={() => onShowNode(viewOf(node), node.id)}
                  >
                    {node.name}
                  </button>
                ) : (
                  <span className="text-xs break-words text-muted">
                    {piece.name}
                    {nodes.complete && " (ya no está en el mapa)"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <PullStatus task={task} onUnlink={actions?.change.onUnlink} />
      {actions && isOpenTask(task) && <ChangeOptions task={task} map={map} {...actions.change} />}
      {actions && (
        <div className="flex flex-wrap gap-2">
          {onEdit && (
            <button
              type="button"
              className={SMALL}
              disabled={busy}
              aria-label={`Editar ${title}`}
              onClick={onEdit}
            >
              Editar
            </button>
          )}
          <ConfirmButton
            label="Borrar"
            target={title}
            disabled={busy}
            onConfirm={() => void run(() => actions.onDelete(id))}
          />
        </div>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </article>
  );
}

function TaskForm({
  draft: { task, fields },
  nodes,
  members,
  onChange,
  onCancel,
  onSave,
}: {
  draft: Draft;
  nodes: MapNodes;
  members: readonly Member[];
  onChange: (fields: TaskFields) => void;
  onCancel: () => void;
  onSave: (draft: Draft) => Promise<ApiResult<Task>>;
}) {
  const { busy, error, run } = useAction();
  const heading = useId();
  const set = (change: Partial<TaskFields>) => onChange({ ...fields, ...change });
  const { title, detail, priority, pieces, assigneeId } = fields;
  const chosen = new Set(pieces.map((piece) => piece.id));
  return (
    <form
      aria-labelledby={heading}
      className="flex flex-col gap-4 rounded-xl border border-accent bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const clean = { ...fields, title: title.trim(), detail: cleanDetail(detail) };
        void run(() => onSave({ task, fields: clean }));
      }}
    >
      <h3 id={heading} className="font-semibold">
        {task === undefined ? "Nueva tarea" : "Cambiar la tarea"}
      </h3>
      <Field label="Qué hay que hacer">
        <input
          autoFocus
          required
          value={title}
          maxLength={TASK_TITLE_MAX}
          disabled={busy}
          placeholder="El formulario de contacto no llega"
          onChange={(event) => set({ title: event.target.value })}
          className={INPUT}
        />
      </Field>
      <Field label="Mensaje del cliente o detalles">
        <textarea
          rows={5}
          value={detail}
          maxLength={TASK_DETAIL_MAX}
          disabled={busy}
          onChange={(event) => set({ detail: event.target.value })}
          className={INPUT}
        />
        <span className="text-xs font-normal text-muted">
          Lo ve todo el equipo. No pegues claves ni contraseñas.
        </span>
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field label="Prioridad">
          <select
            value={priority}
            disabled={busy}
            onChange={(event) => {
              const next = TASK_PRIORITIES.find((value) => value === event.target.value);
              if (next) set({ priority: next });
            }}
            className={INPUT}
          >
            {TASK_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {PRIORITIES[value].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Quién se encarga">
          <select
            value={assigneeId ?? ""}
            disabled={busy}
            onChange={(event) => set({ assigneeId: event.target.value || null })}
            className={INPUT}
          >
            <option value="">Nadie todavía</option>
            {members.map(({ userId, name, email }) => (
              <option key={userId} value={userId}>
                {name ?? email}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <Field label="Piezas afectadas">
          <select
            value=""
            disabled={busy || pieces.length >= TASK_PIECES_MAX}
            onChange={(event) => {
              const node = nodes.items.find(({ id }) => id === event.target.value);
              if (node) set({ pieces: [...pieces, taskPiece(node)] });
            }}
            className={INPUT}
          >
            <option value="">Añadir una pieza…</option>
            {nodes.items
              .filter(({ id }) => !chosen.has(id))
              .map(({ id, path }) => (
                <option key={id} value={id}>
                  {path}
                </option>
              ))}
          </select>
        </Field>
        {pieces.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {pieces.map(({ id, name }) => (
              <li key={id} className="max-w-full">
                <button
                  type="button"
                  className={`${SMALL} max-w-full break-words`}
                  disabled={busy}
                  aria-label={`Quitar ${name}`}
                  onClick={() => set({ pieces: pieces.filter((piece) => piece.id !== id) })}
                >
                  {name} <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">
          También puedes ir al mapa, elegir una pieza y añadirla desde su ficha: lo que escribas
          aquí no se pierde.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? "Guardando…" : task === undefined ? "Crear tarea" : "Guardar"}
        </button>
        <button type="button" className={SECONDARY} disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
      </div>
      <ErrorText error={error} messages={ERRORS} />
    </form>
  );
}
