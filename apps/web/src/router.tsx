/**
 * Rutas de la web (ADR-034, D5), con TanStack Router definidas en código:
 * - `/`: el dashboard con sesión o la bienvenida sin ella (ADR-071), y el visor de ejemplos y archivos, con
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
  useLocation,
  useNavigate,
  type RouterHistory,
} from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { App } from "./App.tsx";
import { useSession, type ApiClient } from "./api/client.ts";
import { isUuid } from "./api/ids.ts";
import { INVITATION_PATH, type Account, type Role, type Workspace } from "./api/parse.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import { Frame } from "./components/Frame.tsx";
import { Rows } from "./components/Rows.tsx";
import {
  ErrorText,
  Loaded,
  PAGE_PADDING,
  PAGE_WIDTH,
  PageHeader,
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
import { clearPendingOpen, pendingOpen } from "./navigation/open-request.ts";
import { DeliveriesScreen, DeliveryScreen } from "./screens/DeliveriesScreen.tsx";
import { DeleteProject } from "./screens/DeleteProject.tsx";
import { EmptyWorkspace } from "./screens/EmptyWorkspace.tsx";
import { HomeScreen } from "./screens/HomeScreen.tsx";
import { HandoverPanel } from "./screens/HandoverPanel.tsx";
import { InvitationScreen } from "./screens/InvitationScreen.tsx";
import { LoginPanel } from "./screens/LoginPanel.tsx";
import { readNewProject } from "./screens/new-project.ts";
import { NewProjectScreen } from "./screens/NewProjectScreen.tsx";
import { NEW_RULES_TEXT, tasksText, urgency } from "./graph/health.ts";
import { useFixes } from "./screens/fixes.tsx";
import { ReportStatus, useHealth } from "./screens/health.tsx";
import { usePieces } from "./screens/pieces.tsx";
import { useTasks } from "./screens/tasks.tsx";
import { useEditing, useMapEditor, type ProposeOptions } from "./screens/proposals.tsx";
import { RecoverPanel } from "./screens/RecoverPanel.tsx";
import { ReviewScreen, ReviewsScreen } from "./screens/ReviewsScreen.tsx";
import { RepositoriesScreen } from "./screens/RepositoriesScreen.tsx";
import { SessionFrame, type ProjectRef } from "./screens/SessionFrame.tsx";
import { SummaryTab } from "./screens/summary.tsx";
import { TeamScreen } from "./screens/TeamScreen.tsx";
import { NEW_CLIENT_HASH, WorkspacesScreen } from "./screens/WorkspacesScreen.tsx";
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

const CRUMB = "text-muted hover:text-ink hover:underline";

/** Dónde está una pantalla (ADR-072): los clientes, el cliente y, si se da, su proyecto. */
function crumbsOf(
  workspace?: { id: string; name: string },
  project?: { id: string; name: string },
): { key: string; link: ReactNode }[] {
  return [
    {
      key: "clientes",
      link: (
        <Link to="/w" className={CRUMB}>
          Clientes
        </Link>
      ),
    },
    ...(workspace
      ? [
          {
            key: workspace.id,
            link: (
              <Link
                to="/w/$workspaceId"
                params={{ workspaceId: workspace.id }}
                className={`${CRUMB} wrap-anywhere`}
              >
                {workspace.name}
              </Link>
            ),
          },
        ]
      : []),
    ...(workspace && project
      ? [
          {
            key: project.id,
            link: (
              <Link
                to="/w/$workspaceId/p/$projectId"
                params={{ workspaceId: workspace.id, projectId: project.id }}
                className={`${CRUMB} wrap-anywhere`}
              >
                {project.name}
              </Link>
            ),
          },
        ]
      : []),
  ];
}

function Shell({
  api,
  project,
  centered = false,
  children,
}: {
  api?: ApiClient;
  project?: ProjectRef;
  /** Una sola tarjeta en el centro: entrar, una invitación o un aviso. */
  centered?: boolean;
  children: ReactNode;
}) {
  const main = (
    <main
      className={`flex flex-1 flex-col overflow-auto print:block print:overflow-visible print:p-0 ${PAGE_PADDING}`}
    >
      <div
        className={`flex flex-col gap-5 print:block print:max-w-none ${centered ? "m-auto w-full max-w-2xl" : PAGE_WIDTH}`}
      >
        {children}
      </div>
    </main>
  );
  if (api) {
    return (
      <SessionFrame api={api} project={project}>
        {main}
      </SessionFrame>
    );
  }
  return <Frame top={<AppHeader />}>{main}</Frame>;
}

function NotFound() {
  return (
    <Shell centered>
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
  onSignedIn,
  children,
}: {
  api: ApiClient;
  /** Tras entrar aquí con la llave. Sin ello, se sigue en la pantalla que se pidió. */
  onSignedIn?: () => void;
  children: (account: Account) => ReactNode;
}) {
  const session = useSession(api);
  if (session.status === "in") return children(session.account);
  if (session.status === "unavailable") return <NotFound />;
  return (
    <Shell api={api} centered>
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
          onDone={onSignedIn}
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

/** El dashboard con sesión; sin ella, la bienvenida. */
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
    // Cambia al pedir el dashboard: el visor cierra lo que tenga abierto.
    const [opened, setOpened] = useState(0);
    const [request, setRequest] = useState(pendingOpen);
    useEffect(clearPendingOpen, []);
    return (
      <App
        key={opened}
        {...(createService ? { createService } : {})}
        request={request}
        renderFrame={(content, onMap, actions) => (
          <SessionFrame
            api={api}
            onMap={onMap}
            actions={actions}
            onHome={() => {
              setRequest(undefined);
              setOpened((count) => count + 1);
            }}
          >
            {content}
          </SessionFrame>
        )}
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
      <Shell api={api} centered>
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
      <Shell api={api} centered>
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
            <PageHeader title="Mi cuenta" text="Tus datos y cómo entras a Infra Map." />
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

/** El enlace cubre toda la fila. */
const ROW = "after:absolute after:inset-0 hover:text-accent hover:underline";

const workspacesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w",
  component: function WorkspacesPage() {
    const { api } = workspacesRoute.useRouteContext();
    const { hash } = useLocation();
    const navigate = useNavigate();
    // Aquí llevan los enlaces de «Entrar»: se entra al dashboard. Un enlace a otra pantalla se queda en ella.
    const enter = () => void navigate({ to: "/", replace: true });
    return (
      <RequireSession api={api} onSignedIn={enter}>
        {({ user, workspaces }) => (
          <Shell api={api}>
            <WorkspacesScreen
              isCreating={hash === NEW_CLIENT_HASH}
              onCreatingChange={(isCreating) =>
                void navigate({ to: "/w", ...(isCreating ? { hash: NEW_CLIENT_HASH } : {}) })
              }
              client={api}
              workspaces={workspaces}
              canCreate={user.canCreateWorkspaces}
              renderLink={({ id }, content) => (
                <Link to="/w/$workspaceId" params={{ workspaceId: id }} className={ROW}>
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

const PROJECT_CELL = "px-5 py-3.5";

/** Los proyectos de un workspace y el estado de sus análisis. Los nombres se pintan como texto. */
function Projects({
  api,
  workspace: { id: workspaceId, name, role },
}: {
  api: ApiClient;
  workspace: Workspace;
}) {
  const load = useCallback(() => api.projects(workspaceId), [api, workspaceId]);
  const { result, reload } = useResource(load);
  const { result: github } = useConnections(api, workspaceId);
  const analyses = useAnalyses(api, workspaceId);
  const checks = useChecks(api, workspaceId);
  const health = useHealth(api, workspaceId, analyses.lastMaps);
  const { data: editing } = useEditing(api, workspaceId);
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
        Crear un proyecto
      </Link>
    );
  return (
    <>
      <PageHeader
        title={name}
        text="Los proyectos de este cliente y cómo va cada uno."
        crumbs={crumbsOf()}
        actions={
          <>
            {role === "owner" && (
              <Link to="/w/$workspaceId/equipo" params={{ workspaceId }} className={SECONDARY}>
                Equipo
              </Link>
            )}
            {/* Sin GitHub en la API no se ofrece. */}
            {hasGithub && githubLink(SECONDARY, "Repositorios de GitHub")}
            {result?.ok && result.value.length > 0 && createLink(PRIMARY)}
          </>
        }
      />
      <Panel title="Proyectos" text="Abre uno para ver su resumen, su mapa y sus tareas." flush>
        <Loaded result={result}>
          {(projects) =>
            projects.length === 0 ? (
              <div className="p-5">
                <EmptyWorkspace
                  role={role}
                  connectLink={
                    hasGithub && analyses.enabled && role === "owner"
                      ? githubLink(PRIMARY, "Conectar un repositorio")
                      : undefined
                  }
                  createLink={createLink(SECONDARY)}
                />
              </div>
            ) : (
              <Rows>
                <table className="w-full text-left text-sm">
                  <thead className="bg-sunken text-xs text-muted max-xl:sr-only xl:sticky xl:top-0 xl:z-1">
                    <tr>
                      {["Proyecto", "Estado", "Tareas", "Mapa", "Comprobaciones de GitHub"].map(
                        (column) => (
                          <th key={column} scope="col" className="px-5 py-2.5 font-semibold">
                            {column}
                          </th>
                        ),
                      )}
                      <th scope="col" className="px-5 py-2.5">
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {/* Lo urgente primero; a igualdad, por nombre, como llegan. */}
                    {projects
                      .toSorted((a, b) => urgencyOf(a) - urgencyOf(b))
                      .map((project) => {
                        const item = health.get(project.id);
                        const open = item?.tasks.open ?? 0;
                        return (
                          <tr
                            key={project.id}
                            className="align-top hover:bg-sunken max-xl:flex max-xl:flex-col max-xl:gap-2 max-xl:px-5 max-xl:py-4 max-xl:*:p-0"
                          >
                            <th
                              scope="row"
                              className={`${PROJECT_CELL} text-base font-semibold wrap-anywhere xl:min-w-32`}
                            >
                              <Link
                                to="/w/$workspaceId/p/$projectId"
                                params={{ workspaceId, projectId: project.id }}
                                className="hover:text-accent hover:underline"
                              >
                                {project.name}
                              </Link>
                            </th>
                            <td className={PROJECT_CELL}>
                              {/* Sin respuesta no se sabe si tiene mapa. */}
                              {item?.report ? (
                                <ReportStatus report={item.report} />
                              ) : item ? (
                                "Sin mapa todavía"
                              ) : (
                                "—"
                              )}
                              {item?.newRules && (
                                <span className="mt-1 block">{NEW_RULES_TEXT}</span>
                              )}
                              {urgencyOf(project) === 0 && (
                                <span className="mt-1.5 inline-block rounded-md bg-err-soft px-2 py-0.5 text-xs text-err">
                                  Urgente
                                </span>
                              )}
                            </td>
                            <td
                              className={`${PROJECT_CELL} ${open === 0 ? "text-muted max-xl:hidden" : ""}`}
                            >
                              {open === 0 ? (
                                0
                              ) : (
                                <Link
                                  to="/w/$workspaceId/p/$projectId"
                                  params={{ workspaceId, projectId: project.id }}
                                  search={{ pantalla: "tareas" }}
                                  className="text-accent underline"
                                >
                                  <span aria-hidden="true" className="max-xl:hidden">
                                    {open}
                                  </span>
                                  <span className="xl:sr-only">
                                    {item && tasksText(item.tasks)}
                                  </span>
                                </Link>
                              )}
                            </td>
                            <td className={PROJECT_CELL}>
                              {analyses.enabled && connected.has(project.id) ? (
                                <AnalysisStatus
                                  inTable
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
                              ) : (
                                <span className="text-muted">
                                  {hasGithub && !connected.has(project.id)
                                    ? "Sin repositorio conectado"
                                    : "—"}
                                </span>
                              )}
                            </td>
                            <td className={PROJECT_CELL}>
                              {checks.enabled && connected.get(project.id) === "ok" ? (
                                <ChecksStatus
                                  inTable
                                  client={api}
                                  workspaceId={workspaceId}
                                  project={project}
                                  checks={checks}
                                  canRequest={role !== "viewer"}
                                  canApprove={role === "owner"}
                                />
                              ) : (
                                <span className="text-muted max-xl:hidden">—</span>
                              )}
                            </td>
                            <td className={PROJECT_CELL}>
                              <div className="flex flex-wrap items-center gap-3 xl:max-w-64 xl:min-w-33 xl:justify-end">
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
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </Rows>
            )
          }
        </Loaded>
      </Panel>
      <p className="font-mono text-xs text-muted">id: {workspaceId}</p>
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
              <Projects key={workspaceId} api={api} workspace={workspace} />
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
              <PageHeader
                title="Equipo"
                text="Quién entra en este cliente, sus invitaciones y los tokens para subir análisis."
                crumbs={crumbsOf(workspace)}
              />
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
              <PageHeader
                title="Repositorios de GitHub"
                text="De dónde sale el código de los proyectos de este cliente."
                crumbs={crumbsOf(workspace)}
              />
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
              <PageHeader
                title="Crear un proyecto"
                text="Elige las piezas y empieza desde cero, con su repositorio y su mapa."
                crumbs={crumbsOf(workspace)}
              />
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
  workspace,
}: {
  api: ApiClient;
  createService: RouterContext["createService"];
  workspaceId: string;
  projectId: string;
  workspace: Workspace | undefined;
}) {
  const role = workspace?.role;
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
      renderFrame={(content, onMap) => (
        <SessionFrame api={api} onMap={onMap} project={{ workspaceId, projectId }}>
          {content}
        </SessionFrame>
      )}
      remote={{
        workspaceId,
        projectId,
        crumbs: crumbsOf(workspace),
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
            workspace={workspaces.find((item) => item.id === workspaceId)}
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
  title,
  text,
  parent,
  children,
}: {
  api: ApiClient;
  workspaceId: string;
  projectId: string;
  title: string;
  text: string;
  /** La lista de la que cuelga, si es un informe concreto. */
  parent?: { key: string; link: ReactNode };
  children: (projectName: string, role: Role) => ReactNode;
}) {
  const load = useCallback(() => api.projects(workspaceId), [api, workspaceId]);
  const { result } = useResource(load);
  const session = useSession(api);
  const workspace =
    session.status === "in"
      ? session.account.workspaces.find((item) => item.id === workspaceId)
      : undefined;
  if (workspace === undefined) return <NotFound />;
  if (!result?.ok) {
    return (
      <Shell api={api} project={{ workspaceId, projectId }}>
        <PageHeader title={title} text={text} crumbs={crumbsOf(workspace)} />
        <Loaded result={result}>{() => null}</Loaded>
      </Shell>
    );
  }
  const project = result.value.find((item) => item.id === projectId);
  if (project === undefined) return <NotFound />;
  return (
    <Shell api={api} project={{ workspaceId, projectId }}>
      <PageHeader
        title={title}
        text={text}
        crumbs={[...crumbsOf(workspace, project), ...(parent ? [parent] : [])]}
      />
      {children(project.name, workspace.role)}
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
            title="Entregas"
            text="Los informes que recibe el cliente y el traspaso de sus cuentas."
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
            title="Entrega"
            text="Una entrega guardada no cambia nunca."
            parent={{
              key: "lista",
              link: (
                <Link to="/w/$workspaceId/p/$projectId/entregas" params={project} className={CRUMB}>
                  Entregas
                </Link>
              ),
            }}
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
            title="Revisiones"
            text="Los informes con los hallazgos de cada revisión."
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
            title="Informe de revisión"
            text="Una revisión cerrada no cambia nunca."
            parent={{
              key: "lista",
              link: (
                <Link
                  to="/w/$workspaceId/p/$projectId/revisiones"
                  params={project}
                  className={CRUMB}
                >
                  Revisiones
                </Link>
              ),
            }}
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
