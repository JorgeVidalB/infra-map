/** Lo que enseña Inicio (ADR-071): cómo va cada cliente y sus proyectos urgentes. Sin rutas nuevas en la API. */
import type { ApiClient } from "../api/client.ts";
import type { ApiResult } from "../api/errors.ts";
import type { Workspace, WorkspaceSummary } from "../api/parse.ts";
import { count, reportText, tasksText, urgency, type Health } from "../graph/health.ts";
import { summarizeChecks } from "./checks.tsx";

/** Algo que atender ya: un proyecto o, si no se sabe cuál, su cliente. */
export interface UrgentItem {
  workspace: Workspace;
  project: { id: string; name: string } | undefined;
  /** Por qué, lo más importante primero. Nunca vacío. */
  reasons: [string, ...string[]];
}

export interface HomeData {
  summaries: ReadonlyMap<string, WorkspaceSummary>;
  urgent: UrgentItem[];
}

/** Qué decir de un proyecto urgente. `failures`: lo que falla fuera de su informe. */
function reasonsOf(health: Health | undefined, failures: string[]): string[] {
  const report = health?.report;
  const red = report?.light === "red";
  const tasks = health && tasksText(health.tasks);
  return [
    ...(report && red ? [reportText(report)] : []),
    ...failures,
    ...(tasks ? [tasks] : []),
    ...(report && !red ? [reportText(report)] : []),
  ];
}

/** Los proyectos urgentes de un cliente, con las mismas reglas que su lista de proyectos. */
async function urgentIn(
  client: ApiClient,
  workspace: Workspace,
  urgentCount: number,
): Promise<UrgentItem[]> {
  const { id } = workspace;
  const [projects, health, jobs, checks, github] = await Promise.all([
    client.projects(id),
    client.health(id),
    client.jobs(id),
    client.checks(id),
    client.github(id),
  ]);
  const found = (projects.ok ? projects.value : []).flatMap((project): UrgentItem[] => {
    const own = health.ok ? health.value.find((item) => item.projectId === project.id) : undefined;
    const job = jobs.ok
      ? jobs.value.items.find((item) => item.projectId === project.id)
      : undefined;
    const check = checks.ok
      ? checks.value.items.find((item) => item.projectId === project.id)
      : undefined;
    const repository = github.ok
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
    const [first, ...rest] = reasonsOf(own, failures);
    if (urgency(own, failures.length > 0) !== 0 || first === undefined) return [];
    return [{ workspace, project, reasons: [first, ...rest] }];
  });
  // Si falló alguna petición, se dice cuántos faltan en vez de callarlos.
  const missing = urgentCount - found.length;
  if (missing <= 0) return found;
  const text = count(missing, "proyecto urgente", "proyectos urgentes");
  return [
    ...found,
    { workspace, project: undefined, reasons: [found.length > 0 ? `Y ${text} más` : text] },
  ];
}

export async function loadHome(
  client: ApiClient,
  workspaces: readonly Workspace[],
): Promise<ApiResult<HomeData>> {
  const result = await client.workspaceSummaries();
  if (!result.ok) return result;
  const summaries = new Map(result.value.map((summary) => [summary.workspaceId, summary]));
  const urgent = await Promise.all(
    workspaces.map((workspace) => {
      const urgentCount = summaries.get(workspace.id)?.urgentCount ?? 0;
      return urgentCount === 0 ? [] : urgentIn(client, workspace, urgentCount);
    }),
  );
  return { ok: true, value: { summaries, urgent: urgent.flat() } };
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
