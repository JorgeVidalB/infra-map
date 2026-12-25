/**
 * Borrar un proyecto (ADR-056, J1). No se puede deshacer, así que hay que escribir su nombre: un clic
 * de más no basta.
 */
import { useState, type FormEvent } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Project } from "../api/parse.ts";
import { ErrorText, Field, INPUT, SMALL, useAction } from "../components/ui.tsx";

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
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  const matches = typed.trim() === project.name.trim();

  if (!asking) {
    return (
      <button
        type="button"
        className={SMALL}
        aria-label={`Borrar ${project.name}`}
        onClick={() => setAsking(true)}
      >
        Borrar
      </button>
    );
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (matches && (await run(() => client.deleteProject(workspaceId, project.id)))) onDeleted();
  };
  const cancel = () => {
    setTyped("");
    setAsking(false);
  };
  return (
    <form
      aria-label={`Borrar ${project.name}`}
      className="flex w-full flex-col gap-3 rounded-lg border border-err p-3 text-sm"
      onSubmit={(event) => void submit(event)}
    >
      <p>
        Se borrarán para siempre <strong className="break-words">{project.name}</strong> y todos sus
        mapas. Tu código en GitHub no se toca.
      </p>
      <Field label="Escribe el nombre del proyecto para confirmar">
        <input
          autoFocus
          autoComplete="off"
          className={INPUT}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </Field>
      <ErrorText error={error} />
      <span className="flex gap-2">
        <button type="submit" className={`${SMALL} text-err`} disabled={busy || !matches}>
          Borrar para siempre
        </button>
        <button type="button" className={SMALL} disabled={busy} onClick={cancel}>
          Cancelar
        </button>
      </span>
    </form>
  );
}
