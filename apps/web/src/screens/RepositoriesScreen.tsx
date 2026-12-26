/**
 * Repositorios de GitHub de un workspace (ADR-055) y sus análisis (ADR-056). Todos ven lo conectado;
 * solo un dueño conecta y desconecta. Lo que se puede conectar lo dice la API, que lo ha preguntado a GitHub.
 */
import { useCallback, useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { GithubConnection, GithubOffer, Project } from "../api/parse.ts";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  SMALL,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { type Analyses, AnalysisStatus, useAnalyses, useConnections } from "./analysis.tsx";
import { useEditing } from "./proposals.tsx";
import { leaveTo } from "../navigation/external.ts";
import { saveNewProject } from "./new-project.ts";

interface ScreenProps {
  client: ApiClient;
  workspaceId: string;
}

const ROW =
  "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm";
/** Con más, se pide filtrar: una cuenta puede tener cientos. */
const SHOWN_MAX = 50;

/** Cómo acabó la vuelta de GitHub, según `?github=` y `?cambios=` (entrada no confiable: solo estos valores). */
export const GITHUB_PROBLEMS: Record<string, string> = {
  cancelado: "No diste permiso en GitHub, así que no ha cambiado nada.",
  caducado: "La conexión con GitHub caducó o empezó en otra pestaña. Inténtalo otra vez.",
  error: "GitHub no respondió como esperábamos. Inténtalo otra vez en unos minutos.",
};

export function RepositoriesScreen({
  client,
  workspaceId,
  isOwner,
  canAnalyze,
  outcome,
  editingOutcome,
  renderProject,
}: ScreenProps & {
  isOwner: boolean;
  canAnalyze: boolean;
  outcome: string | undefined;
  /** Cómo acabó la vuelta de GitHub al activar los cambios (`?cambios=`). */
  editingOutcome: string | undefined;
  renderProject: (project: Project) => ReactNode;
}) {
  const { result, reload } = useConnections(client, workspaceId);
  const analyses = useAnalyses(client, workspaceId);
  // Conectar un repositorio pide también su análisis: se lee antes para no decir que no lo tiene.
  const onChange = async () => {
    await analyses.reload();
    reload();
  };
  return (
    <>
      <Panel title="Repositorios de GitHub">
        <Loaded result={result}>
          {({ enabled, items }) =>
            enabled || items.length > 0 ? (
              <Connected
                client={client}
                workspaceId={workspaceId}
                isOwner={isOwner && enabled}
                connections={items}
                analyses={analyses}
                canAnalyze={canAnalyze}
                renderProject={renderProject}
                onChange={() => void onChange()}
              />
            ) : (
              <p className="text-sm text-muted">Esta instalación no tiene GitHub configurado.</p>
            )
          }
        </Loaded>
      </Panel>
      {isOwner && result?.ok && result.value.enabled && (
        <Connect
          // Al conectar o desconectar cambia lo que se puede elegir.
          key={result.value.items.map((item) => `${item.id}${item.access}`).join()}
          client={client}
          workspaceId={workspaceId}
          connections={result.value.items}
          outcome={outcome}
          onChange={() => void onChange()}
        />
      )}
      {isOwner && result?.ok && result.value.items.length > 0 && (
        <ActivateEditing
          client={client}
          workspaceId={workspaceId}
          connections={result.value.items}
          outcome={editingOutcome}
        />
      )}
    </>
  );
}

/** El permiso aparte para proponer cambios del mapa con un PR (ADR-060). */
function ActivateEditing({
  client,
  workspaceId,
  connections,
  outcome,
}: ScreenProps & { connections: GithubConnection[]; outcome: string | undefined }) {
  const { data } = useEditing(client, workspaceId);
  const { busy, error, go } = useGithub(client.startEditing, workspaceId);
  if (!data.enabled) return null;
  const active = connections.filter((item) => data.projects.includes(item.project.id));
  return (
    <Panel title="Corregir los mapas desde aquí">
      <Problem outcome={outcome} />
      {outcome === "listo" && active.length === 0 && (
        <p role="status" className="text-sm">
          GitHub no nos ha dado permiso en ningún repositorio conectado donde tú puedas escribir. Si
          es de una organización, puede que su dueño tenga que aprobar la app.
        </p>
      )}
      <p className="text-sm">
        {active.length === 0
          ? "Todavía no está activado en ningún repositorio."
          : `Activado en ${active.map((item) => item.fullName).join(", ")}.`}
      </p>
      <p className="text-sm text-muted">
        Es otra app de GitHub, con permiso para proponer cambios. Solo escribe el archivo{" "}
        <code>.infra-map.yaml</code>, siempre en una propuesta (un PR) que tú aceptas: nunca cambia
        tu código ni tu rama principal.
      </p>
      <p className="text-sm text-muted">
        Después de instalarla, GitHub te pedirá autorizarla y verás la frase «Act on your behalf»
        (actuar en tu nombre). Solo la usamos una vez, para comprobar en qué repositorios puedes
        escribir, y no guardamos ese permiso.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => void go(true)}>
          Dar permiso en GitHub
        </button>
        <button type="button" className={SMALL} disabled={busy} onClick={() => void go(false)}>
          Ya lo di: comprobarlo
        </button>
      </div>
      <ErrorText error={error} />
    </Panel>
  );
}

function Connected({
  client,
  workspaceId,
  isOwner,
  connections,
  analyses,
  canAnalyze,
  renderProject,
  onChange,
}: ScreenProps & {
  isOwner: boolean;
  analyses: Analyses;
  canAnalyze: boolean;
  connections: GithubConnection[];
  renderProject: (project: Project) => ReactNode;
  onChange: () => void;
}) {
  const { busy, error, run } = useAction();
  const disconnect = async (id: string) => {
    if (await run(() => client.disconnectRepository(workspaceId, id))) onChange();
  };
  if (connections.length === 0) {
    return <p className="text-sm text-muted">Todavía no hay ningún repositorio conectado.</p>;
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {connections.map((item) => (
          <li key={item.id} className={ROW}>
            <span className="min-w-0 break-words">
              <span className="font-medium">{item.fullName}</span>
              <span className="block text-xs text-muted">
                Proyecto {renderProject(item.project)} · conectado el {formatDate(item.connectedAt)}
              </span>
            </span>
            {isOwner && (
              <ConfirmButton
                label="Desconectar"
                target={item.fullName}
                disabled={busy}
                onConfirm={() => void disconnect(item.id)}
              />
            )}
            {analyses.enabled && (
              <AnalysisStatus
                client={client}
                workspaceId={workspaceId}
                project={item.project}
                analyses={analyses}
                canRequest={canAnalyze}
                access={item.access}
                reconnect={isOwner && <Reconnect client={client} workspaceId={workspaceId} />}
              />
            )}
          </li>
        ))}
      </ul>
      <ErrorText error={error} />
      <p className="text-xs text-muted">
        {analyses.enabled
          ? "El mapa se crea al conectar y se actualiza solo cuando cambia el código de la rama principal."
          : "Aquí no se analizan solos: el mapa se sube con la CLI."}
        {isOwner && (
          <>
            {" "}
            Desconectar conserva el proyecto. Para retirar también el permiso, usa{" "}
            <a
              href="https://github.com/settings/installations"
              rel="noreferrer"
              className="text-accent underline"
            >
              los ajustes de GitHub
            </a>
            .
          </>
        )}
      </p>
    </>
  );
}

function Problem({ outcome }: { outcome: string | undefined }) {
  if (outcome === undefined || !Object.hasOwn(GITHUB_PROBLEMS, outcome)) return null;
  return (
    <p role="alert" className="text-sm text-err">
      {GITHUB_PROBLEMS[outcome]}
    </p>
  );
}

/** Vuelve a pasar por GitHub: el permiso de antes ya no vale. */
function useGithub(start: ApiClient["startGithub"], workspaceId: string) {
  const { busy, error, run } = useAction();
  const go = async (install: boolean) => {
    // Al volver se queda aquí, aunque hubiera un proyecto nuevo a medias (ADR-063).
    saveNewProject(workspaceId, undefined);
    const url = await run(() => start(workspaceId, install));
    if (url !== undefined) leaveTo(url);
  };
  return { busy, error, go };
}

function Reconnect({ client, workspaceId }: ScreenProps) {
  const { busy, error, go } = useGithub(client.startGithub, workspaceId);
  return (
    <>
      <button type="button" className={SMALL} disabled={busy} onClick={() => void go(true)}>
        Volver a dar acceso en GitHub
      </button>
      <ErrorText error={error} />
    </>
  );
}

function Connect({
  client,
  workspaceId,
  connections,
  outcome,
  onChange,
}: ScreenProps & {
  connections: GithubConnection[];
  outcome: string | undefined;
  onChange: () => void;
}) {
  const load = useCallback(() => client.githubOffers(workspaceId), [client, workspaceId]);
  const { result } = useResource(load);
  const { busy, error, go } = useGithub(client.startGithub, workspaceId);
  return (
    <Panel title="Conectar un repositorio">
      <Problem outcome={outcome} />
      <Loaded result={result}>
        {(offers) =>
          offers.length === 0 ? (
            <>
              {outcome === "listo" && (
                <p role="status" className="text-sm">
                  GitHub no nos ha dado ningún repositorio. Si es de una organización, puede que su
                  dueño tenga que aprobar la app: cuando lo haga, pulsa «Ya los elegí».
                </p>
              )}
              <p className="text-sm text-muted">
                En GitHub elegirás qué repositorios podemos leer y confirmarás quién eres. No
                guardamos ninguna clave tuya.
              </p>
              <p className="text-sm text-muted">
                Verás la frase «Act on your behalf» (actuar en tu nombre): GitHub la muestra con
                cualquier app que accede a repositorios. La nuestra solo puede leer, no cambiar tu
                código.
              </p>
              {/* Primero se elige: autorizar antes obligaría a hacerlo otra vez al volver (ADR-055). */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={PRIMARY}
                  disabled={busy}
                  onClick={() => void go(true)}
                >
                  Elegir repositorios en GitHub
                </button>
                <button
                  type="button"
                  className={SMALL}
                  disabled={busy}
                  onClick={() => void go(false)}
                >
                  Ya los elegí: ver la lista
                </button>
              </div>
            </>
          ) : (
            <>
              <Offers
                client={client}
                workspaceId={workspaceId}
                offers={offers}
                connections={connections}
                onChange={onChange}
              />
              <p className="text-sm text-muted">
                ¿Falta alguno? Dale acceso en GitHub. Esta lista dura una hora.
              </p>
              <button
                type="button"
                className={`${SECONDARY} self-start`}
                disabled={busy}
                onClick={() => void go(true)}
              >
                Elegir más en GitHub
              </button>
            </>
          )
        }
      </Loaded>
      <ErrorText error={error} />
    </Panel>
  );
}

const NEW_PROJECT = "";

function Offers({
  client,
  workspaceId,
  offers,
  connections,
  onChange,
}: ScreenProps & {
  offers: GithubOffer[];
  connections: GithubConnection[];
  onChange: () => void;
}) {
  const loadProjects = useCallback(() => client.projects(workspaceId), [client, workspaceId]);
  const { result: projects } = useResource(loadProjects);
  const { busy, error, run } = useAction();
  const [filter, setFilter] = useState("");
  const [projectId, setProjectId] = useState(NEW_PROJECT);

  // Lo que nos quitaron vuelve a su proyecto, con su historial.
  const lost = new Map(
    connections
      .filter((item) => item.access === "removed")
      .map((item) => [item.githubId, item.project]),
  );
  const taken = new Set(connections.map((item) => item.project.id));
  const free = projects?.ok ? projects.value.filter((project) => !taken.has(project.id)) : [];
  const wanted = filter.trim().toLowerCase();
  const matches = offers.filter(
    (offer) => !offer.connected && offer.fullName.toLowerCase().includes(wanted),
  );
  const connect = async (githubId: number) => {
    const target = projectId === NEW_PROJECT ? undefined : projectId;
    const back = lost.get(githubId)?.id;
    if (await run(() => client.connectRepository(workspaceId, githubId, back ?? target)))
      onChange();
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Buscar">
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Guardar su mapa en">
          <select
            value={projectId}
            onChange={(event) => setProjectId(event.target.value)}
            className={INPUT}
          >
            <option value={NEW_PROJECT}>Un proyecto nuevo</option>
            {free.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ErrorText
        error={error}
        messages={{
          already_exists: "ese repositorio o ese proyecto ya está conectado",
          not_found: "la lista ha caducado: vuelve a conectar con GitHub",
          quota_exceeded: "este workspace ya tiene el máximo de proyectos",
        }}
      />
      {matches.length === 0 ? (
        <p className="text-sm text-muted">
          {wanted === ""
            ? `Ya has conectado todos los repositorios a los que nos das acceso.${
                lost.size > 0 ? " Los que perdieron el permiso, vuelve a elegirlos en GitHub." : ""
              }`
            : "Ningún repositorio coincide."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {matches.slice(0, SHOWN_MAX).map((offer) => (
            <li key={offer.githubId} className={ROW}>
              <span className="min-w-0 break-words">
                <span className="font-medium">{offer.fullName}</span>
                <span className="block text-xs text-muted">
                  {offer.isPrivate ? "Privado" : "Público"}
                  {lost.has(offer.githubId) &&
                    ` · vuelve a su proyecto, ${lost.get(offer.githubId)?.name}`}
                </span>
              </span>
              <button
                type="button"
                className={SMALL}
                disabled={busy}
                aria-label={`Conectar ${offer.fullName}`}
                onClick={() => void connect(offer.githubId)}
              >
                Conectar
              </button>
            </li>
          ))}
        </ul>
      )}
      {matches.length > SHOWN_MAX && (
        <p className="text-xs text-muted">
          Se ven {SHOWN_MAX} de {matches.length}: usa el buscador para encontrar el resto.
        </p>
      )}
    </>
  );
}
