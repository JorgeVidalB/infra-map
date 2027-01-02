/** Lo que enseña el dashboard (ADR-072): cómo va cada proyecto de todos los clientes. Sin rutas nuevas en la API. */
import type { Light } from "@infra-map/graph-schema/problems";
import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/errors.ts";
import type { Project, Workspace, WorkspaceSummary } from "../api/parse.ts";
import {
  count,
  NEW_RULES_TEXT,
  reportText,
  tasksText,
  urgency,
  type Health,
} from "../graph/health.ts";
import { summarizeChecks } from "./checks.tsx";

export type Urgency = ReturnType<typeof urgency>;

export interface HomeProject {
  workspace: Workspace;
  project: Project;
  urgency: Urgency;
  /** Qué le pasa, lo más importante primero. Nada si no se sabe. */
  reasons: string[];
  /** La luz de su informe, si se conoce. */
  light: Light | undefined;
  openTasks: number;
  /** Cuándo acabó su último análisis en la nube. */
  analyzedAt: Date | undefined;
}

export interface HomeData {
  summaries: ReadonlyMap<string, WorkspaceSummary>;
  projects: HomeProject[];
  /** Urgentes que no se sabe cuáles son, porque falló alguna petición. */
  unknown: { workspace: Workspace; urgentCount: number }[];
  /** Los clientes cuyos proyectos no se pudieron leer. */
  unread: Workspace[];
}

/** Qué decir de un proyecto. `failures`: lo que falla fuera de su informe. */
function reasonsOf(health: Health | undefined, failures: string[]): string[] {
  const report = health?.report;
  const red = report?.light === "red";
  const tasks = health && tasksText(health.tasks);
  return [
    ...(report && red ? [reportText(report)] : []),
    ...failures,
    ...(tasks && health.tasks.high > 0 ? [tasks] : []),
    ...(report && !red ? [reportText(report)] : []),
    ...(tasks && health.tasks.high === 0 ? [tasks] : []),
    ...(health?.newRules ? [NEW_RULES_TEXT] : []),
  ];
}

/** Los proyectos de un cliente, con las mismas reglas que su lista. Nada si no se pudieron leer. */
async function projectsOf(
  client: ApiClient,
  workspace: Workspace,
  urgentCount: number,
): Promise<HomeProject[] | undefined> {
  const { id } = workspace;
  const [projects, health, jobs, checks, github] = await Promise.all([
    client.projects(id),
    client.health(id),
    client.jobs(id),
    // Solo explican por qué urge algo: sin nada urgente no se piden.
    urgentCount === 0 ? undefined : client.checks(id),
    urgentCount === 0 ? undefined : client.github(id),
  ]);
  if (!projects.ok) return undefined;
  return projects.value.map((project): HomeProject => {
    const own = health.ok ? health.value.find((item) => item.projectId === project.id) : undefined;
    const job = jobs.ok
      ? jobs.value.items.find((item) => item.projectId === project.id)
      : undefined;
    const check = checks?.ok
      ? checks.value.items.find((item) => item.projectId === project.id)
      : undefined;
    const repository = github?.ok
      ? github.value.items.find((item) => item.project.id === project.id)
      : undefined;
    const failures = [
      ...(check?.checks.some((item) => item.state === "failed")
        ? [summarizeChecks(check).text]
        : []),
      ...(job?.state === "failed" ? ["El último análisis falló."] : []),
      ...(repository && repository.access !== "ok"
        ? ["GitHub no nos deja leer su código, así que el mapa no se actualiza."]
        : []),
    ];
    return {
      workspace,
      project,
      urgency: urgency(own, failures.length > 0),
      reasons: reasonsOf(own, failures),
      light: own?.report?.light,
      openTasks: own?.tasks.open ?? 0,
      analyzedAt: job?.state === "done" ? job.finishedAt : undefined,
    };
  });
}

/** Si conviene mirarlo: urge, tiene algo pendiente o falta algo por revisar. */
export function needsAttention({ urgency: level, light, reasons }: HomeProject): boolean {
  return level < 2 || light === "gray" || reasons.includes(NEW_RULES_TEXT);
}

export function unknownText(urgentCount: number): string {
  return `${count(urgentCount, "proyecto urgente", "proyectos urgentes")}. Entra para ver cuál.`;
}

export async function loadHome(
  client: ApiClient,
  workspaces: readonly Workspace[],
): Promise<ApiResult<HomeData>> {
  const result = await client.workspaceSummaries();
  if (!result.ok) return result;
  const summaries = new Map(result.value.map((summary) => [summary.workspaceId, summary]));
  const loaded = await Promise.all(
    workspaces.map(async (workspace) => {
      const summary = summaries.get(workspace.id);
      const urgentCount = summary?.urgentCount ?? 0;
      const projects =
        summary?.projectCount === 0 ? [] : await projectsOf(client, workspace, urgentCount);
      const found = projects?.filter((item) => item.urgency === 0).length ?? 0;
      return { workspace, projects, missing: urgentCount - found };
    }),
  );
  return {
    ok: true,
    value: {
      summaries,
      // Lo urgente primero; a igualdad, por cliente y nombre, como llegan.
      projects: loaded
        .flatMap(({ projects }) => projects ?? [])
        .toSorted((a, b) => a.urgency - b.urgency),
      unknown: loaded.flatMap(({ workspace, missing }) =>
        missing > 0 ? [{ workspace, urgentCount: missing }] : [],
      ),
      unread: loaded.flatMap(({ workspace, projects }) =>
        projects === undefined ? [workspace] : [],
      ),
    },
  };
}

export interface StartOptions {
  canConnect: boolean;
  canCreate: boolean;
}

/** Qué deja hacer la API. Es igual en todos los clientes, así que basta con preguntar en uno. */
export async function loadStartOptions(
  client: ApiClient,
  workspaceId: string | undefined,
): Promise<ApiResult<StartOptions>> {
  if (workspaceId === undefined) {
    return { ok: true, value: { canConnect: false, canCreate: false } };
  }
  const [github, jobs, editing] = await Promise.all([
    client.github(workspaceId),
    client.jobs(workspaceId),
    client.editing(workspaceId),
  ]);
  const canConnect = github.ok && github.value.enabled;
  const canCreate =
    canConnect && jobs.ok && jobs.value.enabled && editing.ok && editing.value.enabled;
  return { ok: true, value: { canConnect, canCreate } };
}
