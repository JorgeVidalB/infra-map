/** Los proyectos de un cliente (ADR-074): una línea por proyecto. Los textos largos y las acciones, en su detalle. */
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Project, RepositoryAccess, Role } from "../api/parse.ts";
import { Rows } from "../components/Rows.tsx";
import { SMALL } from "../components/ui.tsx";
import {
  NEW_RULES_TEXT,
  reportText,
  shortReportText,
  tasksText,
  type Health,
} from "../graph/health.ts";
import { AnalysisStatus, shortAnalysis, type Analyses } from "./analysis.tsx";
import { ChecksStatus, shortChecks, type ChecksResource } from "./checks.tsx";
import { DeleteProject } from "./DeleteProject.tsx";
import { DOTS } from "./health.tsx";

interface ProjectsTableProps {
  client: ApiClient;
  workspaceId: string;
  role: Role;
  /** En el orden en que se ven. */
  projects: Project[];
  health: ReadonlyMap<string, Health>;
  analyses: Analyses;
  checks: ChecksResource;
  /** El permiso de cada proyecto con repositorio; nada si no se sabe. */
  connected: ReadonlyMap<string, RepositoryAccess> | undefined;
  onDeleted: () => void;
}

/** Lo que cabe en una celda. */
export interface Short {
  text: string;
  tone: string;
}

const COLUMNS = [
  ["Proyecto", "lg:w-[30%]"],
  ["Estado", "lg:w-[17%]"],
  ["Tareas", "lg:w-[9%]"],
  ["Mapa", "lg:w-[19%]"],
  ["GitHub", "lg:w-[17%]"],
] as const;
const CELL = "px-5 py-3 lg:truncate";
const UNKNOWN: Short = { text: "—", tone: "text-muted" };

export function ProjectsTable({ projects, ...shared }: ProjectsTableProps) {
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  return (
    <Rows>
      <table className="w-full text-left text-sm lg:table-fixed">
        <thead className="bg-sunken text-xs text-muted max-lg:sr-only lg:sticky lg:top-0 lg:z-1">
          <tr>
            {COLUMNS.map(([name, width]) => (
              <th key={name} scope="col" className={`px-5 py-2.5 font-semibold ${width}`}>
                {name}
              </th>
            ))}
            <th scope="col" className="px-5 py-2.5">
              <span className="sr-only">Detalle</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {projects.map((project) => (
            <ProjectRow
              key={project.id}
              {...shared}
              project={project}
              isOpen={openId === project.id}
              onToggle={() => setOpenId(openId === project.id ? undefined : project.id)}
            />
          ))}
        </tbody>
      </table>
    </Rows>
  );
}

function ProjectRow({
  project,
  isOpen,
  onToggle,
  ...shared
}: Omit<ProjectsTableProps, "projects"> & {
  project: Project;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { workspaceId, health, analyses, checks, connected } = shared;
  const params = { workspaceId, projectId: project.id };
  const item = health.get(project.id);
  const access = connected?.get(project.id);
  const map = !connected
    ? UNKNOWN
    : access === undefined
      ? { text: "Sin repositorio", tone: "text-muted" }
      : !analyses.enabled && access === "ok"
        ? UNKNOWN
        : shortAnalysis(analyses.of(project.id), access, item?.newRules === true);
  const github = checks.enabled && access === "ok" ? shortChecks(checks.of(project.id)) : UNKNOWN;
  const open = item?.tasks.open ?? 0;
  const detailId = `detalle-${project.id}`;
  return (
    <>
      <tr
        className={`hover:bg-sunken max-lg:grid max-lg:grid-cols-[1fr_auto] max-lg:gap-x-3 max-lg:gap-y-1 max-lg:px-5 max-lg:py-3.5 max-lg:*:p-0 ${isOpen ? "bg-sunken" : ""}`}
      >
        <th
          scope="row"
          title={project.name}
          className={`${CELL} text-base font-semibold max-lg:wrap-anywhere`}
        >
          <Link
            to="/w/$workspaceId/p/$projectId"
            params={params}
            className="hover:text-accent hover:underline"
          >
            {project.name}
          </Link>
        </th>
        <td className={`${CELL} max-lg:col-start-1`}>
          {item?.report ? (
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`size-2.5 shrink-0 rounded-full ${DOTS[item.report.light]}`}
              />
              {shortReportText(item.report)}
            </span>
          ) : (
            <span className="text-muted">{item ? "Sin mapa" : "—"}</span>
          )}
        </td>
        <td
          className={`${CELL} max-lg:col-start-1 ${open === 0 ? "text-muted max-lg:hidden" : ""}`}
        >
          {open === 0 ? (
            0
          ) : (
            <Link
              to="/w/$workspaceId/p/$projectId"
              params={params}
              search={{ pantalla: "tareas" }}
              className={`underline ${item!.tasks.high > 0 ? "font-semibold text-err" : "text-accent"}`}
              title={tasksText(item!.tasks)}
            >
              <span aria-hidden="true" className="max-lg:hidden">
                {open}
              </span>
              <span className="lg:sr-only">{tasksText(item!.tasks)}</span>
            </Link>
          )}
        </td>
        <ShortCell label="Mapa" value={map} />
        <ShortCell label="GitHub" value={github} />
        <td className="px-5 py-2 text-right max-lg:col-start-2 max-lg:row-start-1">
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={detailId}
            aria-label={`Detalle de ${project.name}`}
            title={isOpen ? "Cerrar el detalle" : "Ver el detalle y las acciones"}
            onClick={onToggle}
            className="inline-grid size-8 place-items-center rounded-lg text-muted hover:bg-panel hover:text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className={`im-icon size-4.5! transition-transform duration-200 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </td>
      </tr>
      {isOpen && (
        <tr data-detail className="border-t-0 bg-sunken max-lg:block">
          <td id={detailId} colSpan={6} className="px-5 pt-1 pb-4 max-lg:block">
            <Detail {...shared} project={project} health={item} access={access} />
          </td>
        </tr>
      )}
    </>
  );
}

function ShortCell({ label, value }: { label: string; value: Short }) {
  return (
    <td
      title={value === UNKNOWN ? undefined : value.text}
      className={`${CELL} max-lg:col-start-1 ${value.tone} ${value === UNKNOWN ? "max-lg:hidden" : ""}`}
    >
      <span className="text-muted lg:hidden">{label}: </span>
      {value.text}
    </td>
  );
}

function Detail({
  client,
  workspaceId,
  role,
  project,
  health,
  access,
  analyses,
  checks,
  connected,
  onDeleted,
}: Omit<ProjectsTableProps, "projects" | "health"> & {
  project: Project;
  health: Health | undefined;
  access: RepositoryAccess | undefined;
}) {
  const canRequest = role !== "viewer";
  const isOwner = role === "owner";
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-line bg-panel p-4">
      <dl className="grid gap-x-8 gap-y-4 lg:grid-cols-3">
        <Part label="Estado">
          {health?.report ? reportText(health.report) : health ? "Sin mapa todavía." : "—"}
          {health?.newRules && <span className="block">{NEW_RULES_TEXT}</span>}
        </Part>
        <Part label="Mapa">
          {access !== undefined && (analyses.enabled || access !== "ok") ? (
            <AnalysisStatus
              stacked
              client={client}
              workspaceId={workspaceId}
              project={project}
              analyses={analyses}
              canRequest={canRequest}
              access={access}
              reconnect={
                isOwner && (
                  <Link
                    to="/w/$workspaceId/repositorios"
                    params={{ workspaceId }}
                    className={SMALL}
                  >
                    Volver a conectar
                  </Link>
                )
              }
            />
          ) : connected ? (
            "Este proyecto no tiene un repositorio conectado."
          ) : (
            "—"
          )}
        </Part>
        <Part label="Comprobaciones de GitHub">
          {checks.enabled && access === "ok" ? (
            <ChecksStatus
              stacked
              client={client}
              workspaceId={workspaceId}
              project={project}
              checks={checks}
              canRequest={canRequest}
              canApprove={isOwner}
            />
          ) : connected && access !== "ok" ? (
            "No se pueden leer sin acceso a un repositorio."
          ) : (
            "—"
          )}
        </Part>
      </dl>
      <div className="flex flex-wrap items-start justify-end gap-3 border-t border-line pt-4">
        <Link
          to="/w/$workspaceId/p/$projectId/entregas"
          params={{ workspaceId, projectId: project.id }}
          aria-label={`Entregas de ${project.name}`}
          className={SMALL}
        >
          Entregas
        </Link>
        {isOwner && (
          <DeleteProject
            client={client}
            workspaceId={workspaceId}
            project={project}
            onDeleted={onDeleted}
          />
        )}
      </div>
    </div>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}
