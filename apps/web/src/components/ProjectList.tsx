/**
 * Proyectos de un workspace de la API (ADR-034). La lista llega saneada del worker de la API y los
 * nombres se pintan como texto.
 */
import { useEffect, useState } from "react";
import type { ApiClient } from "../api/client.ts";
import { API_ERROR_MESSAGES, type ApiResult, type ProjectItem } from "../api/protocol.ts";

interface ProjectListProps {
  client: ApiClient;
  workspaceId: string;
  /** Enlace a un proyecto: lo pinta el router. */
  renderLink: (project: ProjectItem) => React.ReactNode;
}

export function ProjectList({ client, workspaceId, renderLink }: ProjectListProps) {
  const [result, setResult] = useState<ApiResult<ProjectItem[]> | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void client.projects(workspaceId).then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [client, workspaceId]);

  return (
    <section
      aria-labelledby="projects-title"
      className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-line bg-panel p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="projects-title" className="text-lg font-medium">
          Proyectos
        </h2>
        <button
          type="button"
          onClick={() => void client.signOut()}
          className="rounded-md border border-line px-3 py-1 text-xs hover:border-accent"
        >
          Olvidar el token
        </button>
      </div>
      {result === undefined && (
        <p role="status" className="text-sm text-muted">
          Cargando…
        </p>
      )}
      {result !== undefined && !result.ok && (
        <p role="alert" className="text-sm text-err">
          No se pudo leer la lista: {API_ERROR_MESSAGES[result.error]}.
        </p>
      )}
      {result?.ok && result.value.length === 0 && (
        <p className="text-sm text-muted">
          Este workspace aún no tiene proyectos. Súbelo con <code>infra-map push</code>.
        </p>
      )}
      {result?.ok && result.value.length > 0 && (
        <ul className="flex flex-col gap-2">
          {result.value.map((project) => (
            <li key={project.id}>{renderLink(project)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
