/** Qué deja hacer la API al empezar un proyecto: conectar un repositorio y crear uno nuevo. */
import type { ApiClient } from "../api/client.ts";

export interface StartOptions {
  canConnect: boolean;
  canCreate: boolean;
}

/** El menú está en todas las pantallas: lo que se supo no se pregunta otra vez hasta recargar. */
const known = new WeakMap<ApiClient, Map<string, StartOptions>>();

/** Es igual en todos los clientes, así que basta con preguntar en uno. Un fallo no se recuerda. */
export async function loadStartOptions(
  client: ApiClient,
  workspaceId: string,
): Promise<StartOptions> {
  const saved = known.get(client)?.get(workspaceId);
  if (saved) return saved;
  const [github, jobs, editing] = await Promise.all([
    client.github(workspaceId),
    client.jobs(workspaceId),
    client.editing(workspaceId),
  ]);
  const canConnect = github.ok && github.value.enabled;
  const canCreate =
    canConnect && jobs.ok && jobs.value.enabled && editing.ok && editing.value.enabled;
  const options = { canConnect, canCreate };
  if (github.ok && jobs.ok && editing.ok) {
    known.set(
      client,
      (known.get(client) ?? new Map<string, StartOptions>()).set(workspaceId, options),
    );
  }
  return options;
}
