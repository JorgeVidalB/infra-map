/**
 * Dashboard: lo primero que se ve con sesión (ADR-071 y ADR-072). Las cifras de todos los clientes, lo que
 * requiere atención, los accesos rápidos y todos los proyectos. Solo lectura: cada cosa se hace en su pantalla.
 */
import { Link } from "@tanstack/react-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Workspace } from "../api/parse.ts";
import { OpenFile } from "../components/OpenFile.tsx";
import { ErrorText, PageHeader, Panel, useResource } from "../components/ui.tsx";
import type { OpenActions } from "../components/Welcome.tsx";
import { EXAMPLES } from "../graph/examples.ts";
import { count } from "../graph/health.ts";
import { IDLE_POLL_MS, TIME, usePolling } from "./analysis.tsx";
import { DOTS } from "./health.tsx";
import {
  loadHome,
  loadStartOptions,
  needsAttention,
  unknownText,
  type HomeData,
  type HomeProject,
  type Urgency,
} from "./home-data.ts";
import { NEW_CLIENT_HASH } from "./WorkspacesScreen.tsx";

/** Lo que se enseña en «Requiere tu atención»; el resto está en la lista de proyectos. */
const ATTENTION_MAX = 6;

type Filter = "all" | "urgent" | "tasks";

const FILTERS: readonly { id: Filter; label: string; has: (item: HomeProject) => boolean }[] = [
  { id: "all", label: "Todos", has: () => true },
  { id: "urgent", label: "Urgentes", has: ({ urgency }) => urgency === 0 },
  { id: "tasks", label: "Con tareas", has: ({ openTasks }) => openTasks > 0 },
];

export function HomeScreen({
  client,
  workspaces,
  canCreateWorkspaces,
  onFile,
  onExample,
}: OpenActions & {
  client: ApiClient;
  workspaces: Workspace[];
  canCreateWorkspaces: boolean;
}) {
  const load = useCallback(() => loadHome(client, workspaces), [client, workspaces]);
  const { result, refresh } = useResource(load);
  usePolling(refresh, IDLE_POLL_MS);
  const [filter, setFilter] = useState<Filter>("all");
  const list = useRef<HTMLDivElement>(null);
  const data = result?.ok ? result.value : undefined;
  const show = (next: Filter) => {
    setFilter(next);
    list.current?.scrollIntoView?.({ block: "start" });
    list.current?.focus({ preventScroll: true });
  };
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Dashboard" text="Cómo van tus proyectos y qué necesita tu atención." />
      {result === undefined && (
        <p role="status" className="text-muted">
          Mirando cómo van tus proyectos…
        </p>
      )}
      {result?.ok === false && <ErrorText error={result.error} />}
      {data && workspaces.length > 0 && (
        <Totals data={data} clientCount={workspaces.length} onShow={show} />
      )}
      <div className="flex flex-wrap items-start gap-5">
        {workspaces.length === 0 ? (
          <div className="min-w-0 flex-[3_1_26rem]">
            <Panel title="Todavía no tienes clientes">
              <p className="text-muted">
                {canCreateWorkspaces
                  ? "Crea el primero para empezar a añadir sus proyectos."
                  : "Pide una invitación a quien lleve tu proyecto."}
              </p>
            </Panel>
          </div>
        ) : (
          data && (
            <div className="min-w-0 flex-[3_1_26rem]">
              <Attention data={data} />
            </div>
          )
        )}
        <div className="min-w-0 flex-[2_1_18rem]">
          <Shortcuts
            client={client}
            workspaces={workspaces}
            canCreateWorkspaces={canCreateWorkspaces}
            onFile={onFile}
            onExample={onExample}
          />
        </div>
      </div>
      {data && data.projects.length + data.unread.length > 0 && (
        <div ref={list} tabIndex={-1} className="outline-none">
          <Projects data={data} filter={filter} onFilter={setFilter} />
        </div>
      )}
    </div>
  );
}

const TILE =
  "flex min-w-0 flex-col rounded-xl border border-line bg-panel px-5 py-4 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

function TileContent({
  label,
  total,
  text,
  tone,
}: {
  label: string;
  total: number;
  text: string;
  tone: "err" | "warn" | "plain";
}) {
  const dot = { err: "bg-err", warn: "bg-warn", plain: "bg-accent" }[tone];
  const color = { err: "text-err", warn: "text-warn", plain: "" }[tone];
  return (
    <>
      <span className="flex items-center gap-2 text-sm font-medium text-muted">
        <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${dot}`} />
        {label}
      </span>
      <span className={`mt-2 text-3xl font-bold tabular-nums ${color}`}>{total}</span>
      <span className="mt-1 text-sm text-muted">{text}</span>
    </>
  );
}

/** Las cifras de todos los clientes. Cada una lleva a lo que cuenta. */
function Totals({
  data: { summaries },
  clientCount,
  onShow,
}: {
  data: HomeData;
  clientCount: number;
  onShow: (filter: Filter) => void;
}) {
  const all = [...summaries.values()];
  const urgent = all.reduce((total, item) => total + item.urgentCount, 0);
  const tasks = all.reduce((total, item) => total + item.openTasks, 0);
  const projects = all.reduce((total, item) => total + item.projectCount, 0);
  return (
    <ul
      aria-label="Cifras"
      className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4 [&>li]:flex [&>li>*]:flex-1"
    >
      <li>
        <button type="button" className={TILE} onClick={() => onShow("urgent")}>
          <TileContent
            label="Urgentes"
            total={urgent}
            text="Proyectos que atender ya"
            tone={urgent > 0 ? "err" : "plain"}
          />
        </button>
      </li>
      <li>
        <button type="button" className={TILE} onClick={() => onShow("tasks")}>
          <TileContent
            label="Tareas"
            total={tasks}
            text="Sin cerrar"
            tone={tasks > 0 ? "warn" : "plain"}
          />
        </button>
      </li>
      <li>
        <button type="button" className={TILE} onClick={() => onShow("all")}>
          <TileContent
            label="Proyectos"
            total={projects}
            text="En todos los clientes"
            tone="plain"
          />
        </button>
      </li>
      <li>
        <Link to="/w" className={TILE}>
          <TileContent label="Clientes" total={clientCount} text="Con acceso" tone="plain" />
        </Link>
      </li>
    </ul>
  );
}

const BADGES: Record<Urgency, { label: string; style: string }> = {
  0: { label: "Urgente", style: "bg-err-soft text-err" },
  1: { label: "Importante", style: "bg-warn-soft text-warn" },
  2: { label: "Aviso", style: "bg-sunken text-muted" },
};

const ROW =
  "flex w-full items-center gap-3.5 px-5 py-3.5 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

function AttentionContent({
  level,
  name,
  children,
}: {
  level: Urgency;
  name: string;
  children: ReactNode;
}) {
  const { label, style } = BADGES[level];
  return (
    <>
      <span
        className={`w-24 shrink-0 rounded-md px-2 py-1 text-center text-xs font-semibold ${style}`}
      >
        {label}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold break-words">{name}</span>
        <span className="block text-sm break-words text-muted">{children}</span>
      </span>
      <Icon path="M9 6l6 6-6 6" />
    </>
  );
}

/** De lo más urgente a lo informativo. Si no se sabe qué proyecto es, lleva a su cliente. */
function Attention({ data: { projects, unknown, unread } }: { data: HomeData }) {
  const items = projects.filter(needsAttention);
  const rest = items.length - ATTENTION_MAX;
  const isEmpty = items.length + unknown.length === 0;
  return (
    <Panel title="Requiere tu atención" text="De lo más urgente a lo informativo." flush>
      {isEmpty ? (
        <p className="px-5 py-4 text-muted">
          {unread.length > 0
            ? "No pudimos mirar todos tus proyectos."
            : projects.length === 0
              ? "Aquí verás qué atender primero, en cuanto tengas un proyecto."
              : "No hay nada pendiente con las reglas actuales. Abre cada proyecto para ver qué falta por revisar."}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {unknown.map(({ workspace, urgentCount }) => (
            <li key={workspace.id}>
              <Link to="/w/$workspaceId" params={{ workspaceId: workspace.id }} className={ROW}>
                <AttentionContent level={0} name={workspace.name}>
                  {unknownText(urgentCount)}
                </AttentionContent>
              </Link>
            </li>
          ))}
          {items.slice(0, ATTENTION_MAX).map(({ workspace, project, urgency, reasons }) => (
            <li key={project.id}>
              <Link
                to="/w/$workspaceId/p/$projectId"
                params={{ workspaceId: workspace.id, projectId: project.id }}
                className={ROW}
              >
                <AttentionContent level={urgency} name={project.name}>
                  {[workspace.name, ...reasons.slice(0, 2)].join(" · ")}
                </AttentionContent>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && (
        <p className="border-t border-line px-5 py-3 text-sm text-muted">
          Y {count(rest, "proyecto más", "proyectos más")} en la lista de abajo.
        </p>
      )}
    </Panel>
  );
}

const CELL = "px-5 py-3.5";

/** Todos los proyectos de todos los clientes. En pantallas estrechas, el cliente y el estado van bajo el nombre. */
function Projects({
  data: { projects, unread },
  filter,
  onFilter,
}: {
  data: HomeData;
  filter: Filter;
  onFilter: (filter: Filter) => void;
}) {
  const shown = projects.filter(FILTERS.find(({ id }) => id === filter)?.has ?? (() => true));
  return (
    <Panel
      title="Proyectos"
      text="Todos, de todos los clientes."
      flush
      action={
        <div role="group" aria-label="Filtro" className="flex flex-wrap gap-2">
          {FILTERS.map(({ id, label, has }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => onFilter(id)}
              className={`rounded-full border px-3.5 py-1.5 text-sm ${filter === id ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line hover:border-accent"}`}
            >
              {label} · {projects.filter(has).length}
            </button>
          ))}
        </div>
      }
    >
      {unread.length > 0 && (
        <p role="alert" className="border-b border-line px-5 py-3 text-sm text-err">
          No pudimos leer los proyectos de {unread.map(({ name }) => name).join(", ")}.
        </p>
      )}
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-muted">Ninguno.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="bg-sunken text-xs text-muted max-md:sr-only">
            <tr>
              {["Proyecto", "Cliente", "Estado", "Tareas", "Último análisis"].map((name) => (
                <th key={name} scope="col" className="px-5 py-2.5 font-semibold">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((item) => (
              <ProjectRow key={item.project.id} item={item} />
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function ProjectRow({ item }: { item: HomeProject }) {
  const { workspace, project, urgency, light, reasons, openTasks, analyzedAt } = item;
  const params = { workspaceId: workspace.id, projectId: project.id };
  const dot = urgency === 0 ? "bg-err" : light ? DOTS[light] : "bg-muted/40";
  return (
    <tr className="hover:bg-sunken max-md:flex max-md:flex-col max-md:gap-1 max-md:px-5 max-md:py-3.5 max-md:*:p-0">
      <th scope="row" className={`${CELL} text-base font-semibold wrap-anywhere`}>
        <Link
          to="/w/$workspaceId/p/$projectId"
          params={params}
          className="hover:text-accent hover:underline"
        >
          {project.name}
        </Link>
      </th>
      <td className={`${CELL} text-muted wrap-anywhere`}>{workspace.name}</td>
      <td className={CELL}>
        <span className="flex items-baseline gap-2">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${dot}`} />
          {reasons[0] ?? "Sin mapa todavía"}
        </span>
      </td>
      <td className={`${CELL} ${openTasks === 0 ? "text-muted max-md:hidden" : ""}`}>
        {openTasks === 0 ? (
          0
        ) : (
          <Link
            to="/w/$workspaceId/p/$projectId"
            params={params}
            search={{ pantalla: "tareas" }}
            className="text-accent underline"
          >
            {openTasks}
            <span className="md:sr-only">
              {openTasks === 1 ? " tarea sin cerrar" : " tareas sin cerrar"}
            </span>
          </Link>
        )}
      </td>
      <td className={`${CELL} text-muted ${analyzedAt ? "" : "max-md:hidden"}`}>
        {analyzedAt ? TIME.format(analyzedAt) : "—"}
      </td>
    </tr>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon shrink-0">
      <path d={path} />
    </svg>
  );
}

function ActionText({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
        <Icon path={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm text-muted">{text}</span>
      </span>
      <Icon path="M9 6l6 6-6 6" />
    </>
  );
}

/** Lleva a una pantalla de un cliente; si hay varios, antes pregunta en cuál. */
function ClientAction({
  to,
  owned,
  children,
}: {
  to: "/w/$workspaceId/repositorios" | "/w/$workspaceId/nuevo";
  owned: Workspace[];
  children: ReactNode;
}) {
  const [only] = owned;
  if (owned.length === 1 && only) {
    return (
      <Link to={to} params={{ workspaceId: only.id }} className={ROW}>
        {children}
      </Link>
    );
  }
  return (
    <details>
      <summary className={`${ROW} cursor-pointer list-none`}>{children}</summary>
      <p className="ml-18.5 text-sm font-medium">¿Para qué cliente?</p>
      <ul className="mb-3 ml-18.5">
        {owned.map(({ id, name }) => (
          <li key={id}>
            <Link
              to={to}
              params={{ workspaceId: id }}
              className="block py-1.5 text-sm break-words text-accent underline"
            >
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Shortcuts({
  client,
  workspaces,
  canCreateWorkspaces,
  onFile,
  onExample,
}: OpenActions & { client: ApiClient; workspaces: Workspace[]; canCreateWorkspaces: boolean }) {
  // Conectar y crear son cosa de un dueño.
  const owned = workspaces.filter(({ role }) => role === "owner");
  const firstId = owned[0]?.id;
  const load = useCallback(() => loadStartOptions(client, firstId), [client, firstId]);
  const { result } = useResource(load);
  const options = result?.ok ? result.value : undefined;
  const [example] = EXAMPLES;
  return (
    <Panel title="Accesos rápidos" text="Lo que más se usa." flush>
      <ul className="divide-y divide-line">
        {options?.canConnect && (
          <li>
            <ClientAction to="/w/$workspaceId/repositorios" owned={owned}>
              <ActionText
                icon="M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 9v6M18 11c0 4-6 3-10 5"
                title="Revisar un proyecto"
                text="Conecta su repositorio de GitHub y el mapa se crea solo."
              />
            </ClientAction>
          </li>
        )}
        {options?.canCreate && (
          <li>
            <ClientAction to="/w/$workspaceId/nuevo" owned={owned}>
              <ActionText
                icon="M12 5v14M5 12h14"
                title="Crear un proyecto"
                text="Elige las piezas y empieza desde cero."
              />
            </ClientAction>
          </li>
        )}
        {canCreateWorkspaces && (
          <li>
            <Link to="/w" hash={NEW_CLIENT_HASH} className={ROW}>
              <ActionText
                icon="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"
                title="Nuevo cliente"
                text="Con sus proyectos y su equipo."
              />
            </Link>
          </li>
        )}
        <li>
          <OpenFile onFile={onFile} className={ROW}>
            <ActionText
              icon="M14 3H6v18h12V7zM14 3v4h4"
              title="Abrir un mapa guardado"
              text="Un archivo graph.json. No sale de tu navegador."
            />
          </OpenFile>
        </li>
      </ul>
      {example && (
        <p className="border-t border-line px-5 py-3 text-sm">
          <button
            type="button"
            className="text-accent underline"
            onClick={() => onExample(example)}
          >
            Ver un proyecto de ejemplo
          </button>
        </p>
      )}
    </Panel>
  );
}
