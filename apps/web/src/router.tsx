/**
 * Rutas de la web (ADR-034, D5), con TanStack Router definidas en código:
 * - `/`: Inicio con sesión o la bienvenida sin ella (ADR-071), y el visor de ejemplos y archivos, con
 *   `?ejemplo=&vista=&nodo=&lente=`;
 * - `/invitacion` y `/recuperar`: alta con un enlace y entrada con un código (ADR-054);
 * - `/cuenta`: llaves, códigos y sesiones;
 * - `/w`, `/w/$workspaceId` y `/w/$workspaceId/equipo`: mis workspaces, sus proyectos y su equipo;
 * - `/w/$workspaceId/repositorios`: los de GitHub, con `?github=` o `?cambios=` al volver de allí
 *   (ADR-055 y ADR-060);
 * - `/w/$workspaceId/nuevo`: crear un proyecto desde cero (ADR-063); la vuelta de GitHub llega a
 *   `repositorios`, que la pasa aquí si hay uno a medias;
 * - `/w/$workspaceId/p/$projectId`: el último grafo del proyecto, con `?vista=&nodo=&lente=` y, si es uno anterior,
 *   `&version=` (ADR-066);
 * - `/w/$workspaceId/p/$projectId/entregas`, y con `/$deliveryId`: los informes de entrega y el traspaso (ADR-065);
 * - `/w/$workspaceId/p/$projectId/revisiones`, y con `/$reviewId`: los informes de revisión (ADR-068).
 *
 * Lo que exige sesión pide entrar en la misma dirección: no hay vueltas que validar.
 *
 * El router solo elige la pantalla. Dentro del visor, la vista y el nodo siguen en la History API
 * (`navigation/url.ts`, ADR-023), que el router observa. La URL es entrada no confiable: los ids se
 * validan como UUID antes de usarse y la query se lee siempre como texto (nunca como JSON).
 */
import {
  createBrowserHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Navigate,
  Outlet,
  useNavigate,
  type RouterHistory,
} from "@tanstack/react-router";
import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { App } from "./App.tsx";
import { useSession, type ApiClient } from "./api/client.ts";
import { isUuid } from "./api/ids.ts";
import { INVITATION_PATH, type Account, type Role } from "./api/parse.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import {
  ErrorText,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  SMALL,
  useResource,
} from "./components/ui.tsx";
import { Welcome, type OpenActions } from "./components/Welcome.tsx";
import { ROOT_VIEW } from "./graph/views.ts";
import { readVersion, routeSearchFor, type Screen } from "./navigation/url.ts";
import { createWorkerService } from "./worker/client.ts";
import { AccountScreen } from "./screens/AccountScreen.tsx";
import { ChangesTab, OldMapNotice } from "./screens/changes.tsx";
import { ChecksStatus, ProjectChecksNotice, useChecks } from "./screens/checks.tsx";
import { AnalysisStatus, NewMapNotice, useAnalyses, useConnections } from "./screens/analysis.tsx";
import { DeliveriesScreen, DeliveryScreen } from "./screens/DeliveriesScreen.tsx";
import { DeleteProject } from "./screens/DeleteProject.tsx";
import { EmptyWorkspace } from "./screens/EmptyWorkspace.tsx";
import { HomeScreen } from "./screens/HomeScreen.tsx";
import { HandoverPanel } from "./screens/HandoverPanel.tsx";
import { InvitationScreen } from "./screens/InvitationScreen.tsx";
import { LoginPanel } from "./screens/LoginPanel.tsx";
import { readNewProject } from "./screens/new-project.ts";
import { NewProjectScreen } from "./screens/NewProjectScreen.tsx";
import { tasksText, urgency } from "./graph/health.ts";
import { useFixes } from "./screens/fixes.tsx";
import { HealthStatus, useHealth } from "./screens/health.tsx";
import { usePieces } from "./screens/pieces.tsx";
import { useTasks } from "./screens/tasks.tsx";
import { useEditing, useMapEditor, type ProposeOptions } from "./screens/proposals.tsx";
import { RecoverPanel } from "./screens/RecoverPanel.tsx";
import { ReviewScreen, ReviewsScreen } from "./screens/ReviewsScreen.tsx";
import { RepositoriesScreen } from "./screens/RepositoriesScreen.tsx";
import { SummaryTab } from "./screens/summary.tsx";
import { TeamScreen } from "./screens/TeamScreen.tsx";
import { WorkspacesScreen } from "./screens/WorkspacesScreen.tsx";
import type { GraphInfo, GraphService } from "./worker/protocol.ts";

export interface RouterContext {
  api: ApiClient;
  /** Para los tests: el servicio del grafo en el propio hilo. */
  createService?: (() => GraphService) | undefined;
}

/** La query como texto: el router no reinterpreta ni reescribe `?vista=…` (ADR-009). */
function parseSearch(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search));
}

function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (typeof value === "string") params.set(key, value);
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

const LINK = "text-sm text-accent underline";
const NAV_LINK = "text-sm text-muted hover:text-ink hover:underline";

/** Enlaces de la sesión. Si la web no tiene API, no hay ninguno. */
function SessionNav({
  api,
  onHome,
  children,
}: {
  api: ApiClient;
  /** Al volver a Inicio desde un ejemplo o un archivo: la ruta es la misma y el visor no se entera. */
  onHome?: () => void;
  children?: ReactNode;
}) {
  const session = useSession(api);
  const navigate = useNavigate();
  if (session.status !== "in" && session.status !== "out") return null;
  const logout = async () => {
    await api.logout();
    void navigate({ to: "/" });
  };
  const goHome = (event: MouseEvent) => {
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (onHome === undefined || newTab) return;
    event.preventDefault();
    void navigate({ to: "/" }).then(onHome);
  };
  return (
    <nav aria-label="Sesión" className="ml-auto flex flex-wrap items-center gap-4">
      {session.status === "out" ? (
        <Link to="/w" className={NAV_LINK}>
          Entrar
        </Link>
      ) : (
        <>
          {children}
          <Link to="/" className={NAV_LINK} onClick={goHome}>
            Inicio
          </Link>
          <Link to="/w" className={NAV_LINK}>
            Clientes
          </Link>
          <Link to="/cuenta" className={NAV_LINK}>
            Mi cuenta
          </Link>
          <button type="button" className={NAV_LINK} onClick={() => void logout()}>
            Salir
          </button>
        </>
      )}
    </nav>
  );
}

function Shell({ api, children }: { api?: ApiClient; children: ReactNode }) {
  return (
    <div className="flex h-screen flex-col bg-bg text-ink print:block print:h-auto print:bg-panel">
      <div className="print:hidden">
        <AppHeader nav={api && <SessionNav api={api} />} />
      </div>
      <main className="flex flex-1 flex-col items-center gap-6 overflow-auto p-6 *:first:mt-auto *:last:mb-auto print:block print:overflow-visible print:p-0">
        {children}
      </main>
    </div>
  );
}

function NotFound() {
  return (
    <Shell>
      <section className="flex flex-col items-center gap-3 text-center">
        <h2 className="text-lg font-medium">Esta página no existe</h2>
        <Link to="/" className="text-sm text-accent underline">
          Ir al inicio
        </Link>
      </section>
    </Shell>
  );
}

/** Pinta `children` con la cuenta de la sesión; sin ella, pide entrar en esta misma dirección. */
function RequireSession({
  api,
  children,
}: {
  api: ApiClient;
  children: (account: Account) => ReactNode;
}) {
  const session = useSession(api);
  if (session.status === "in") return children(session.account);
  if (session.status === "unavailable") return <NotFound />;
  return (
    <Shell api={api}>
      {session.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Cargando…
        </p>
      )}
      {session.status === "failed" && (
        <Panel title="No se pudo comprobar tu sesión">
          <ErrorText error={session.error} />
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            onClick={() => void api.session.refresh()}
          >
            Reintentar
          </button>
        </Panel>
      )}
      {session.status === "out" && (
        <LoginPanel
          client={api}
          recoverLink={
            <Link to="/recuperar" className={LINK}>
              Usa un código de recuperación
            </Link>
          }
        />
      )}
    </Shell>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

const signInLink = (className: string) => (
  <Link to="/w" className={className}>
    Entrar
  </Link>
);

/** Inicio con sesión; sin ella, la bienvenida. */
function Home({ api, ...actions }: OpenActions & { api: ApiClient }) {
  const session = useSession(api);
  if (session.status === "loading") {
    return (
      <p role="status" className="text-sm text-muted">
        Cargando…
      </p>
    );
  }
  if (session.status === "in") {
    const { user, workspaces } = session.account;
    return (
      <HomeScreen
        client={api}
        workspaces={workspaces}
        canCreateWorkspaces={user.canCreateWorkspaces}
        {...actions}
      />
    );
  }
  return (
    <Welcome {...actions} signIn={session.status === "unavailable" ? undefined : signInLink} />
  );
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: function IndexScreen() {
    const { api, createService } = indexRoute.useRouteContext();
    // Cambia al pedir Inicio: el visor cierra lo que tenga abierto.
    const [opened, setOpened] = useState(0);
    return (
      <App
        key={opened}
        {...(createService ? { createService } : {})}
        nav={<SessionNav api={api} onHome={() => setOpened((count) => count + 1)} />}
        renderHome={(actions) => <Home api={api} {...actions} />}
      />
    );
  },
});

const invitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: INVITATION_PATH,
  component: function InvitationPage() {
    const { api } = invitationRoute.useRouteContext();
    const navigate = useNavigate();
    return (
      <Shell api={api}>
        <InvitationScreen
          client={api}
          onEnter={(workspaceId) =>
            void navigate({ to: "/w/$workspaceId", params: { workspaceId } })
          }
        />
      </Shell>
    );
  },
});

const recoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/recuperar",
  component: function RecoverPage() {
    const { api } = recoverRoute.useRouteContext();
    const navigate = useNavigate();
    return (
      <Shell api={api}>
        <RecoverPanel client={api} onDone={() => void navigate({ to: "/cuenta" })} />
      </Shell>
    );
  },
});

const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/cuenta",
  component: function AccountPage() {
    const { api } = accountRoute.useRouteContext();
    const navigate = useNavigate();
    return (
      <RequireSession api={api}>
        {(account) => (
          <Shell api={api}>
            <AccountScreen
              client={api}
              account={account}
              onLogout={() => void navigate({ to: "/" })}
            />
          </Shell>
        )}
      </RequireSession>
    );
  },
});

const CARD = "block rounded-lg border border-line p-3 hover:border-accent";

const workspacesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w",
  component: function WorkspacesPage() {
    const { api } = workspacesRoute.useRouteContext();
    const navigate = useNavigate();
    return (
      <RequireSession api={api}>
        {({ user, workspaces }) => (
          <Shell api={api}>
            <WorkspacesScreen
              client={api}
              workspaces={workspaces}
              canCreate={user.canCreateWorkspaces}
              renderLink={({ id }, content) => (
                <Link to="/w/$workspaceId" params={{ workspaceId: id }} className={CARD}>
                  {content}
                </Link>
              )}
              onCreated={(workspaceId) =>
                void navigate({ to: "/w/$workspaceId", params: { workspaceId } })
              }
            />
          </Shell>
        )}
      </RequireSession>
    );
  },
});

/** Los proyectos de un workspace y el estado de sus análisis. Los nombres se pintan como texto. */
function Projects({ api, workspaceId, role }: { api: ApiClient; workspaceId: string; role: Role }) {
  const load = useCallback(() => api.projects(workspaceId), [api, workspaceId]);
  const { result, reload } = useResource(load);
  const { result: github } = useConnections(api, workspaceId);
  const analyses = useAnalyses(api, workspaceId);
  const checks = useChecks(api, workspaceId);
  const health = useHealth(api, workspaceId, analyses.lastMaps);
  const { data: editing } = useEditing(api, workspaceId);
  const taskLink = (projectId: string) => {
    const item = health.get(projectId);
    const label = item && tasksText(item.tasks);
    return (
      label && (
        <Link
          to="/w/$workspaceId/p/$projectId"
          params={{ workspaceId, projectId }}
          search={{ pantalla: "tareas" }}
          className="text-accent underline"
        >
          {label}
        </Link>
      )
    );
  };
  const hasGithub = github?.ok === true && github.value.enabled;
  const canCreate = hasGithub && analyses.enabled && editing.enabled && role === "owner";
  const connected = new Map(
    github?.ok ? github.value.items.map((item) => [item.project.id, item.access]) : [],
  );
  const urgencyOf = ({ id }: { id: string }) =>
    urgency(
      health.get(id),
      checks.of(id)?.checks.some((check) => check.state === "failed") === true ||
        analyses.of(id)?.state === "failed" ||
        (connected.get(id) ?? "ok") !== "ok",
    );
  const githubLink = (className: string, text: string) => (
    <Link to="/w/$workspaceId/repositorios" params={{ workspaceId }} className={className}>
      {text}
    </Link>
  );
  const createLink = (className: string) =>
    canCreate && (
      <Link to="/w/$workspaceId/nuevo" params={{ workspaceId }} className={className}>
        Crear un proyecto desde cero
      </Link>
    );
  return (
    <>
      <Loaded result={result}>
        {(projects) =>
          projects.length === 0 ? (
            <EmptyWorkspace
              role={role}
              connectLink={
                hasGithub && analyses.enabled && role === "owner"
                  ? githubLink(PRIMARY, "Conectar un repositorio")
                  : undefined
              }
              createLink={createLink(SECONDARY)}
            />
          ) : (
            <ul className="flex flex-col gap-3">
              {/* Lo urgente primero; a igualdad, por nombre, como llegan. */}
              {projects
                .toSorted((a, b) => urgencyOf(a) - urgencyOf(b))
                .map((project) => (
                  <li key={project.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      to="/w/$workspaceId/p/$projectId"
                      params={{ workspaceId, projectId: project.id }}
                      className={`${CARD} min-w-0 flex-1 font-medium break-words`}
                    >
                      {project.name}
                    </Link>
                    {urgencyOf(project) === 0 && (
                      <span className="rounded-md bg-err-soft px-2 py-0.5 text-xs text-err">
                        Urgente
                      </span>
                    )}
                    <Link
                      to="/w/$workspaceId/p/$projectId/entregas"
                      params={{ workspaceId, projectId: project.id }}
                      aria-label={`Entregas de ${project.name}`}
                      className={LINK}
                    >
                      Entregas
                    </Link>
                    {role === "owner" && (
                      <DeleteProject
                        client={api}
                        workspaceId={workspaceId}
                        project={project}
                        onDeleted={reload}
                      />
                    )}
                    {health.has(project.id) && (
                      <HealthStatus health={health.get(project.id)!} tasks={taskLink(project.id)} />
                    )}
                    {analyses.enabled && connected.has(project.id) && (
                      <AnalysisStatus
                        client={api}
                        workspaceId={workspaceId}
                        project={project}
                        analyses={analyses}
                        canRequest={role !== "viewer"}
                        access={connected.get(project.id)}
                        reconnect={
                          role === "owner" &&
                          githubLink("text-accent underline", "Volver a conectar")
                        }
                      />
                    )}
                    {checks.enabled && connected.get(project.id) === "ok" && (
                      <ChecksStatus
                        client={api}
                        workspaceId={workspaceId}
                        project={project}
                        checks={checks}
                        canRequest={role !== "viewer"}
                        canApprove={role === "owner"}
                      />
                    )}
                  </li>
                ))}
            </ul>
          )
        }
      </Loaded>
      {result?.ok && result.value.length > 0 && createLink(LINK)}
      {/* Sin GitHub en la API no se ofrece. */}
      {hasGithub && githubLink(LINK, "Repositorios de GitHub")}
    </>
  );
}

/**
 * Un proyecto que no se pudo abrir. Si se está analizando no es un error: aún no hay mapa. Avisa en
 * cuanto lo haya.
 */
function PendingAnalysis({
  api,
  workspaceId,
  projectId,
  canRequest,
  onReady,
  problem,
}: {
  api: ApiClient;
  workspaceId: string;
  projectId: string;
  canRequest: boolean;
  onReady: () => void;
  problem: ReactNode;
}) {
  const analyses = useAnalyses(api, workspaceId);
  const job = analyses.of(projectId);
  const waiting = job?.state === "queued" || job?.state === "running";
  // Solo si se le ha visto en marcha: con uno ya terminado, volver a cargar daría el mismo error.
  const [waited, setWaited] = useState(false);
  if (waiting && !waited) setWaited(true);
  const ready = waited && job?.state === "done";
  useEffect(() => {
    if (ready) onReady();
  }, [ready, onReady]);
  // Hasta saber si se está analizando no se da por error: en un proyecto nuevo sería un parpadeo.
  if (!analyses.checked) {
    return (
      <p role="status" className="text-sm text-muted">
        Abriendo el proyecto…
      </p>
    );
  }
  if (!analyses.enabled || job === undefined) return problem;
  const status = (
    <AnalysisStatus
      client={api}
      workspaceId={workspaceId}
      project={{ id: projectId, name: "este proyecto" }}
      analyses={analyses}
      canRequest={canRequest}
    />
  );
  if (waiting || ready) {
    return (
      <Panel title="Estamos creando el mapa">
        <p className="text-sm text-muted">Se abrirá aquí en cuanto esté listo.</p>
        {status}
        <Link to="/w/$workspaceId" params={{ workspaceId }} className={LINK}>
          Volver a los proyectos
        </Link>
      </Panel>
    );
  }
  return (
    <>
      {problem}
      <Panel title="Último análisis">{status}</Panel>
    </>
  );
}

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId",
  component: function WorkspacePage() {
    const { api } = workspaceRoute.useRouteContext();
    const { workspaceId } = workspaceRoute.useParams();
    if (!isUuid(workspaceId)) return <NotFound />;
    return (
      <RequireSession api={api}>
        {({ workspaces }) => {
          const workspace = workspaces.find((item) => item.id === workspaceId);
          if (!workspace) return <NotFound />;
          return (
            <Shell api={api}>
              <Panel title={workspace.name}>
                <Projects
                  key={workspaceId}
                  api={api}
                  workspaceId={workspaceId}
                  role={workspace.role}
                />
                {workspace.role === "owner" && (
                  <Link to="/w/$workspaceId/equipo" params={{ workspaceId }} className={LINK}>
                    Equipo, invitaciones y tokens
                  </Link>
                )}
                <p className="font-mono text-xs text-muted">id: {workspaceId}</p>
              </Panel>
            </Shell>
          );
        }}
      </RequireSession>
    );
  },
});

const teamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/equipo",
  component: function TeamPage() {
    const { api } = teamRoute.useRouteContext();
    const { workspaceId } = teamRoute.useParams();
    const navigate = useNavigate();
    const leave = async () => {
      await navigate({ to: "/w" });
      await api.session.refresh();
    };
    return (
      <RequireSession api={api}>
        {({ user, workspaces }) => {
          const workspace = workspaces.find((item) => item.id === workspaceId);
          // La API lo comprueba en cada petición; aquí solo se evita una pantalla llena de errores.
          if (workspace?.role !== "owner") return <NotFound />;
          return (
            <Shell api={api}>
              <Link to="/w/$workspaceId" params={{ workspaceId }} className={LINK}>
                Volver a {workspace.name}
              </Link>
              <TeamScreen
                key={workspaceId}
                client={api}
                workspaceId={workspaceId}
                workspaceName={workspace.name}
                userId={user.id}
                onSelfChange={() => void api.session.refresh()}
                onDeleted={() => void leave()}
              />
            </Shell>
          );
        }}
      </RequireSession>
    );
  },
});

const repositoriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/repositorios",
  component: function RepositoriesPage() {
    const { api } = repositoriesRoute.useRouteContext();
    const { workspaceId } = repositoriesRoute.useParams();
    const { github, cambios } = repositoriesRoute.useSearch() as Record<string, string | undefined>;
    return (
      <RequireSession api={api}>
        {({ workspaces }) => {
          const workspace = workspaces.find((item) => item.id === workspaceId);
          if (workspace === undefined) return <NotFound />;
          // GitHub devuelve siempre aquí: si se estaba creando un proyecto, se sigue allí.
          const isBack = github !== undefined || cambios !== undefined;
          if (isBack && workspace.role === "owner" && readNewProject(workspaceId) !== undefined) {
            return (
              <Navigate
                replace
                to="/w/$workspaceId/nuevo"
                params={{ workspaceId }}
                search={{ ...(github ? { github } : {}), ...(cambios ? { cambios } : {}) }}
              />
            );
          }
          return (
            <Shell api={api}>
              <Link to="/w/$workspaceId" params={{ workspaceId }} className={LINK}>
                Volver a {workspace.name}
              </Link>
              <RepositoriesScreen
                key={workspaceId}
                client={api}
                workspaceId={workspaceId}
                isOwner={workspace.role === "owner"}
                canAnalyze={workspace.role !== "viewer"}
                outcome={github}
                editingOutcome={cambios}
                renderProject={(project) => (
                  <Link
                    to="/w/$workspaceId/p/$projectId"
                    params={{ workspaceId, projectId: project.id }}
                    className="text-accent underline"
                  >
                    {project.name}
                  </Link>
                )}
              />
            </Shell>
          );
        }}
      </RequireSession>
    );
  },
});

const newProjectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/nuevo",
  component: function NewProjectPage() {
    const { api } = newProjectRoute.useRouteContext();
    const { workspaceId } = newProjectRoute.useParams();
    const { github, cambios } = newProjectRoute.useSearch() as Record<string, string | undefined>;
    const navigate = useNavigate();
    return (
      <RequireSession api={api}>
        {({ workspaces }) => {
          const workspace = workspaces.find((item) => item.id === workspaceId);
          if (workspace?.role !== "owner") return <NotFound />;
          return (
            <Shell api={api}>
              <Link to="/w/$workspaceId" params={{ workspaceId }} className={LINK}>
                Volver a {workspace.name}
              </Link>
              <NewProjectScreen
                key={workspaceId}
                client={api}
                workspaceId={workspaceId}
                outcome={github}
                editingOutcome={cambios}
                onCreated={(projectId) =>
                  void navigate({
                    to: "/w/$workspaceId/p/$projectId",
                    params: { workspaceId, projectId },
                  })
                }
                renderProject={(project) => (
                  <Link
                    to="/w/$workspaceId/p/$projectId"
                    params={{ workspaceId, projectId: project.id }}
                    className="text-accent underline"
                  >
                    {project.name}
                  </Link>
                )}
              />
            </Shell>
          );
        }}
      </RequireSession>
    );
  },
});

const FIRST_VIEW = { view: ROOT_VIEW, node: undefined, lens: undefined };

/** El visor con el último mapa de un proyecto, o uno anterior, sus avisos y sus cambios. */
function ProjectViewer({
  api,
  createService,
  workspaceId,
  projectId,
  role,
}: {
  api: ApiClient;
  createService: RouterContext["createService"];
  workspaceId: string;
  projectId: string;
  role: Role | undefined;
}) {
  const navigate = useNavigate();
  // Cambia al terminar un análisis que se esperaba o al pedir el mapa nuevo: el visor se abre otra vez,
  // en la misma vista de la URL.
  const [opened, setOpened] = useState(0);
  const reopen = useCallback(() => setOpened((count) => count + 1), []);
  // Un mapa anterior (ADR-066): la URL manda, y el visor se abre otra vez al cambiar.
  const [version, setVersion] = useState(() => readVersion(location.search));
  // En qué visor se avisó de un mapa más nuevo: al abrir otro, deja de valer solo.
  const viewer = `${opened}/${version ?? ""}`;
  const [outdated, setOutdated] = useState<string | undefined>(undefined);
  const markOutdated = useCallback(() => setOutdated(viewer), [viewer]);
  const canRequest = role !== undefined && role !== "viewer";
  const { result: github } = useConnections(api, workspaceId);
  const editing = useEditing(api, workspaceId);
  const repository = github?.ok
    ? github.value.items.find((item) => item.project.id === projectId)?.fullName
    : undefined;
  const project = {
    client: api,
    workspaceId,
    projectId,
    editing,
    canPropose: canRequest,
    connected:
      github?.ok === true &&
      github.value.items.some((item) => item.project.id === projectId && item.access === "ok"),
    activateLink:
      role === "owner" ? (
        <Link
          to="/w/$workspaceId/repositorios"
          params={{ workspaceId }}
          className="text-accent underline"
        >
          Activarlo en Repositorios
        </Link>
      ) : undefined,
  };
  const tasks = useTasks(project);
  const propose: ProposeOptions = {
    ...project,
    hasNewMap: outdated === viewer,
    task: tasks.change,
  };
  const editor = useMapEditor(propose);
  const renderFix = useFixes(propose);
  const renderPieces = usePieces(propose);
  const openNew = () => {
    editor?.forget();
    reopen();
  };
  const openVersion = (next: string | undefined, screen: Screen) => {
    const target = { ...FIRST_VIEW, screen };
    history.pushState(null, "", `${location.pathname}${routeSearchFor(target, next)}`);
    // El último puede haber cambiado desde que se abrió.
    if (next === version) openNew();
    else setVersion(next);
  };
  const isOld = version !== undefined;
  return (
    <App
      key={viewer}
      {...(createService ? { createService } : {})}
      nav={
        <SessionNav api={api}>
          <Link
            to="/w/$workspaceId/p/$projectId/entregas"
            params={{ workspaceId, projectId }}
            className={NAV_LINK}
          >
            Entregas
          </Link>
          <Link
            to="/w/$workspaceId/p/$projectId/revisiones"
            params={{ workspaceId, projectId }}
            className={NAV_LINK}
          >
            Revisiones
          </Link>
        </SessionNav>
      }
      remote={{
        workspaceId,
        projectId,
        onClose: () => void navigate({ to: "/w/$workspaceId", params: { workspaceId } }),
        history: {
          version,
          onVersionChange: setVersion,
          render: (openedId, onShowNode) => (
            <ChangesTab
              client={api}
              workspaceId={workspaceId}
              projectId={projectId}
              openedId={openedId}
              repository={repository}
              createService={createService ?? createWorkerService}
              onShowNode={onShowNode}
              onOpen={(id) => openVersion(id, "report")}
            />
          ),
        },
        notice: isOld ? (
          <OldMapNotice
            client={api}
            workspaceId={workspaceId}
            projectId={projectId}
            version={version}
            onClose={() => openVersion(undefined, "changes")}
          />
        ) : (
          <>
            <ProjectChecksNotice
              client={api}
              workspaceId={workspaceId}
              project={{ id: projectId, name: "este proyecto" }}
              canRequest={canRequest}
              canApprove={role === "owner"}
            />
            <NewMapNotice
              client={api}
              workspaceId={workspaceId}
              projectId={projectId}
              onFound={markOutdated}
              onOpen={openNew}
            />
          </>
        ),
        // Desde un mapa anterior no se cambia nada: podría pisar algo más nuevo (H9).
        ...(isOld
          ? {}
          : {
              ...(editor ? { editor } : {}),
              ...(renderFix ? { renderFix } : {}),
              ...(renderPieces ? { renderPieces } : {}),
              tasks,
              renderSummary: (info: GraphInfo, onShowScreen: (screen: Screen) => void) => (
                <SummaryTab
                  client={api}
                  workspaceId={workspaceId}
                  projectId={projectId}
                  info={info}
                  tasks={tasks.result}
                  onShowScreen={onShowScreen}
                  renderReviewsLink={(hasReviews) => (
                    <Link
                      to="/w/$workspaceId/p/$projectId/revisiones"
                      params={{ workspaceId, projectId }}
                      className={SMALL}
                    >
                      {role === "owner" && !hasReviews
                        ? "Preparar la revisión"
                        : "Ver las revisiones"}
                    </Link>
                  )}
                  deliveriesLink={
                    <Link
                      to="/w/$workspaceId/p/$projectId/entregas"
                      params={{ workspaceId, projectId }}
                      className={SMALL}
                    >
                      Ver las entregas
                    </Link>
                  }
                />
              ),
              renderProblem: (problem: ReactNode) => (
                <PendingAnalysis
                  problem={problem}
                  api={api}
                  workspaceId={workspaceId}
                  projectId={projectId}
                  canRequest={canRequest}
                  onReady={reopen}
                />
              ),
            }),
      }}
    />
  );
}

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId",
  component: function ProjectScreen() {
    const { api, createService } = projectRoute.useRouteContext();
    const { workspaceId, projectId } = projectRoute.useParams();
    if (!isUuid(workspaceId) || !isUuid(projectId)) return <NotFound />;
    return (
      <RequireSession api={api}>
        {({ workspaces }) => (
          <ProjectViewer
            key={`${workspaceId}/${projectId}`}
            api={api}
            createService={createService}
            workspaceId={workspaceId}
            projectId={projectId}
            role={workspaces.find((item) => item.id === workspaceId)?.role}
          />
        )}
      </RequireSession>
    );
  },
});

/** Una pantalla de las entregas o de las revisiones, con el nombre del proyecto y si se es dueño. */
function ReportsShell({
  api,
  workspaceId,
  projectId,
  renderBack,
  children,
}: {
  api: ApiClient;
  workspaceId: string;
  projectId: string;
  renderBack: (projectName: string) => ReactNode;
  children: (projectName: string, role: Role) => ReactNode;
}) {
  const load = useCallback(() => api.projects(workspaceId), [api, workspaceId]);
  const { result } = useResource(load);
  const session = useSession(api);
  const role =
    session.status === "in"
      ? session.account.workspaces.find((item) => item.id === workspaceId)?.role
      : undefined;
  if (role === undefined) return <NotFound />;
  if (!result?.ok) {
    return (
      <Shell api={api}>
        <Loaded result={result}>{() => null}</Loaded>
      </Shell>
    );
  }
  const project = result.value.find((item) => item.id === projectId);
  if (project === undefined) return <NotFound />;
  return (
    <Shell api={api}>
      <div className="print:hidden">{renderBack(project.name)}</div>
      {children(project.name, role)}
    </Shell>
  );
}

const deliveriesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId/entregas",
  component: function DeliveriesPage() {
    const { api } = deliveriesRoute.useRouteContext();
    const { workspaceId, projectId } = deliveriesRoute.useParams();
    const navigate = useNavigate();
    if (!isUuid(workspaceId) || !isUuid(projectId)) return <NotFound />;
    const project = { workspaceId, projectId };
    return (
      <RequireSession api={api}>
        {() => (
          <ReportsShell
            key={projectId}
            api={api}
            {...project}
            renderBack={(name) => (
              <Link to="/w/$workspaceId/p/$projectId" params={project} className={LINK}>
                Volver a {name}
              </Link>
            )}
          >
            {(projectName, role) => (
              <DeliveriesScreen
                client={api}
                {...project}
                projectName={projectName}
                canDeliver={role === "owner"}
                renderLink={({ id }, content) => (
                  <Link
                    to="/w/$workspaceId/p/$projectId/entregas/$deliveryId"
                    params={{ ...project, deliveryId: id }}
                    className="font-medium text-accent underline"
                  >
                    {content}
                  </Link>
                )}
                onSaved={(deliveryId) =>
                  void navigate({
                    to: "/w/$workspaceId/p/$projectId/entregas/$deliveryId",
                    params: { ...project, deliveryId },
                  })
                }
              >
                <HandoverPanel client={api} {...project} canMark={role === "owner"} />
              </DeliveriesScreen>
            )}
          </ReportsShell>
        )}
      </RequireSession>
    );
  },
});

const deliveryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId/entregas/$deliveryId",
  component: function DeliveryPage() {
    const { api } = deliveryRoute.useRouteContext();
    const { workspaceId, projectId, deliveryId } = deliveryRoute.useParams();
    if (![workspaceId, projectId, deliveryId].every(isUuid)) return <NotFound />;
    const project = { workspaceId, projectId };
    return (
      <RequireSession api={api}>
        {() => (
          <ReportsShell
            key={deliveryId}
            api={api}
            {...project}
            renderBack={() => (
              <Link to="/w/$workspaceId/p/$projectId/entregas" params={project} className={LINK}>
                Volver a las entregas
              </Link>
            )}
          >
            {() => <DeliveryScreen client={api} {...project} deliveryId={deliveryId} />}
          </ReportsShell>
        )}
      </RequireSession>
    );
  },
});

const reviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId/revisiones",
  component: function ReviewsPage() {
    const { api } = reviewsRoute.useRouteContext();
    const { workspaceId, projectId } = reviewsRoute.useParams();
    const navigate = useNavigate();
    if (!isUuid(workspaceId) || !isUuid(projectId)) return <NotFound />;
    const project = { workspaceId, projectId };
    return (
      <RequireSession api={api}>
        {() => (
          <ReportsShell
            key={projectId}
            api={api}
            {...project}
            renderBack={(name) => (
              <Link to="/w/$workspaceId/p/$projectId" params={project} className={LINK}>
                Volver a {name}
              </Link>
            )}
          >
            {(projectName, role) => (
              <ReviewsScreen
                client={api}
                {...project}
                projectName={projectName}
                canReview={role === "owner"}
                renderLink={({ id }, content) => (
                  <Link
                    to="/w/$workspaceId/p/$projectId/revisiones/$reviewId"
                    params={{ ...project, reviewId: id }}
                    className="font-medium text-accent underline"
                  >
                    {content}
                  </Link>
                )}
                onClosed={(reviewId) =>
                  void navigate({
                    to: "/w/$workspaceId/p/$projectId/revisiones/$reviewId",
                    params: { ...project, reviewId },
                  })
                }
              />
            )}
          </ReportsShell>
        )}
      </RequireSession>
    );
  },
});

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId/revisiones/$reviewId",
  component: function ReviewPage() {
    const { api } = reviewRoute.useRouteContext();
    const { workspaceId, projectId, reviewId } = reviewRoute.useParams();
    if (![workspaceId, projectId, reviewId].every(isUuid)) return <NotFound />;
    const project = { workspaceId, projectId };
    return (
      <RequireSession api={api}>
        {() => (
          <ReportsShell
            key={reviewId}
            api={api}
            {...project}
            renderBack={() => (
              <Link to="/w/$workspaceId/p/$projectId/revisiones" params={project} className={LINK}>
                Volver a las revisiones
              </Link>
            )}
          >
            {() => <ReviewScreen client={api} {...project} reviewId={reviewId} />}
          </ReportsShell>
        )}
      </RequireSession>
    );
  },
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  invitationRoute,
  recoverRoute,
  accountRoute,
  workspacesRoute,
  workspaceRoute,
  teamRoute,
  repositoriesRoute,
  newProjectRoute,
  projectRoute,
  deliveriesRoute,
  deliveryRoute,
  reviewsRoute,
  reviewRoute,
]);

export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    history: history ?? createBrowserHistory(),
    parseSearch,
    stringifySearch,
    defaultNotFoundComponent: NotFound,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
