/** Borrar un proyecto (ADR-056, J1). */
import type { ApiClient } from "../api/client.ts";
import type { Project } from "../api/parse.ts";
import { ConfirmDelete } from "./ConfirmDelete.tsx";

export function DeleteProject({
  client,
  workspaceId,
  project,
  onDeleted,
}: {
  client: ApiClient;
  workspaceId: string;
  project: Project;
  onDeleted: () => void;
}) {
  return (
    <ConfirmDelete
      button="Borrar"
      target={project.name}
      phrase={project.name}
      fieldLabel="Escribe el nombre del proyecto para confirmar"
      remove={() => client.deleteProject(workspaceId, project.id)}
      onDeleted={onDeleted}
    >
      Se borrarán para siempre <strong className="break-words">{project.name}</strong> y todos sus
      mapas. Tu código en GitHub no se toca.
    </ConfirmDelete>
  );
}
