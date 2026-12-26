import { type Static, Type } from "typebox";

import type { CheckState, RepositoryCheck } from "../db/schema.ts";
import { CHECK_NAME_MAX, MAX_CHECKS_PER_REPOSITORY } from "../domain/limits.ts";
import { GithubError, Id, parse } from "./http.ts";
import { type AppKey, installationClient, type InstalledRepository } from "./installation.ts";

// Comprobaciones de GitHub Actions en la rama por defecto (ADR-059). Usa un permiso aparte del que lee
// el código: quien no haya aprobado `actions: read` se queda sin este estado, no sin su mapa.
// Referencia: https://docs.github.com/en/rest/actions/workflow-runs

export type ChecksResult =
  | { readonly allowed: true; readonly items: readonly RepositoryCheck[] }
  | { readonly allowed: false };

export interface ChecksReader {
  /**
   * Las de la rama por defecto, o las del PR de una rama nuestra (ADR-060). Falla con `GithubError` si
   * GitHub no contesta o ya no deja leer el repositorio.
   */
  readonly read: (repo: InstalledRepository, proposalBranch?: string) => Promise<ChecksResult>;
}

const Workflows = Type.Object({
  workflows: Type.Array(
    Type.Object({ id: Id, name: Type.String(), path: Type.String(), state: Type.String() }),
  ),
});

const Runs = Type.Object({
  workflow_runs: Type.Array(
    Type.Object({
      id: Id,
      workflow_id: Id,
      event: Type.String(),
      status: Type.Union([Type.String(), Type.Null()]),
      conclusion: Type.Union([Type.String(), Type.Null()]),
      updated_at: Type.String({
        pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$",
      }),
      head_repository: Type.Union([Type.Object({ id: Id }), Type.Null()]),
    }),
  ),
});
type Run = Static<typeof Runs>["workflow_runs"][number];

/**
 * Lo que solo puede lanzar quien escribe en el repositorio, o GitHub. Un comentario o el PR de una copia
 * ajena también ejecutan workflows: no pueden decidir el estado del proyecto.
 */
const TRUSTED_EVENTS = new Set([
  "push",
  "schedule",
  "workflow_dispatch",
  "repository_dispatch",
  "dynamic",
]);

/** En una rama creada por nosotros, también lo que lanza su PR. */
const PROPOSAL_EVENTS = new Set([...TRUSTED_EVENTS, "pull_request"]);

/** Las actualizaciones de Dependabot también son ejecuciones, pero no comprueban el proyecto. */
const DEPENDABOT_PATH = "dynamic/dependabot/";

const CONCLUSIONS: Readonly<Record<string, CheckState>> = {
  success: "ok",
  neutral: "ok",
  failure: "failed",
  timed_out: "failed",
  startup_failure: "failed",
  cancelled: "stopped",
  stale: "stopped",
  action_required: "stopped",
};

/** Nada si la ejecución no comprobó nada (`skipped`) o GitHub usa un valor nuevo. */
function stateOf({ status, conclusion }: Run): CheckState | undefined {
  if (status !== "completed") return "running";
  return Object.hasOwn(CONCLUSIONS, conclusion ?? "") ? CONCLUSIONS[conclusion ?? ""] : undefined;
}

/** El nombre lo escribe el repositorio: sin caracteres invisibles ni de control, y corto. */
function cleanName(name: string): string {
  const text = name.replaceAll(/\p{C}+/gu, " ").trim();
  return Array.from(text).slice(0, CHECK_NAME_MAX).join("") || "Sin nombre";
}

// Si hay más de las que caben, se quedan las que más importan.
const PRIORITY: readonly CheckState[] = ["failed", "running", "stopped", "ok"];
const byPriority = (a: RepositoryCheck, b: RepositoryCheck) =>
  PRIORITY.indexOf(a.state) - PRIORITY.indexOf(b.state) || a.name.localeCompare(b.name, "es");

/** La última ejecución de cada workflow que sigue existiendo. GitHub las da de la más nueva a la más vieja. */
function lastOfEach(
  githubId: number,
  events: ReadonlySet<string>,
  { workflows }: Static<typeof Workflows>,
  { workflow_runs: runs }: Static<typeof Runs>,
): RepositoryCheck[] {
  const names = new Map(
    workflows
      .filter(({ state, path }) => state === "active" && !path.startsWith(DEPENDABOT_PATH))
      .map(({ id, name }) => [id, cleanName(name)]),
  );
  const found = new Map<number, RepositoryCheck>();
  for (const run of runs) {
    const id = run.workflow_id;
    const name = names.get(id);
    const state = stateOf(run);
    if (name === undefined || state === undefined || found.has(id)) continue;
    if (!events.has(run.event) || run.head_repository?.id !== githubId) continue;
    found.set(id, { id, name, state, runId: run.id, at: run.updated_at });
  }
  return [...found.values()].toSorted(byPriority).slice(0, MAX_CHECKS_PER_REPOSITORY);
}

export function checksReader(key: AppKey): ChecksReader {
  const { request, grant, use, discard } = installationClient(key);
  return {
    read: async (repo, proposalBranch) => {
      let granted: string;
      try {
        granted = await grant(repo, { actions: "read", metadata: "read" });
      } catch (error) {
        // GitHub responde 422 cuando la instalación no tiene uno de los permisos pedidos.
        if (error instanceof GithubError && error.status === 422) return { allowed: false };
        throw error;
      }
      return use(repo, granted, async (token, { full_name: name, default_branch: branch }) => {
        const events = proposalBranch === undefined ? TRUSTED_EVENTS : PROPOSAL_EVENTS;
        const query = new URLSearchParams({
          branch: proposalBranch ?? branch,
          per_page: "100",
          exclude_pull_requests: "true",
        });
        const [workflows, runs] = await Promise.all([
          request(`/repos/${name}/actions/workflows?per_page=100`, token),
          request(`/repos/${name}/actions/runs?${query}`, token),
        ]);
        const items = lastOfEach(
          repo.githubId,
          events,
          parse(Workflows, workflows),
          parse(Runs, runs),
        );
        await discard(token);
        return { allowed: true, items };
      });
    },
  };
}
