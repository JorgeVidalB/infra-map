/**
 * Rutas de la web (ADR-034, D5), con TanStack Router definidas en código:
 * - `/`: el visor de siempre (ejemplos y archivos), con `?ejemplo=&vista=&nodo=&lente=`;
 * - `/w/$workspaceId`: conectar con un token de lectura y lista de proyectos;
 * - `/w/$workspaceId/p/$projectId`: el último grafo del proyecto, con `?vista=&nodo=&lente=`.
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
  Outlet,
  useNavigate,
  type RouterHistory,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { App } from "./App.tsx";
import { useApiConnected, type ApiClient } from "./api/client.ts";
import { isUuid } from "./api/ids.ts";
import type { ProjectItem } from "./api/protocol.ts";
import { AppHeader } from "./components/AppHeader.tsx";
import { ConnectForm } from "./components/ConnectForm.tsx";
import { ProjectList } from "./components/ProjectList.tsx";
import type { GraphService } from "./worker/protocol.ts";

export interface RouterContext {
  /** Cliente del worker de la API, o `undefined` si el build no tiene API (D3). */
  api: ApiClient | undefined;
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

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen flex-col bg-bg text-ink">
      <AppHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-6 overflow-auto p-6">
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

/** Muestra `children` si el worker de la API tiene token; si no, el formulario para pegarlo. */
function RequireToken({ api, children }: { api: ApiClient; children: ReactNode }) {
  const connected = useApiConnected(api);
  return connected ? children : <Shell>{<ConnectForm client={api} />}</Shell>;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: function IndexScreen() {
    const { api, createService } = indexRoute.useRouteContext();
    const navigate = useNavigate();
    return (
      <App
        {...(createService ? { createService } : {})}
        onWorkspace={
          api
            ? (workspaceId) => void navigate({ to: "/w/$workspaceId", params: { workspaceId } })
            : undefined
        }
      />
    );
  },
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId",
  component: function WorkspaceScreen() {
    const { api } = workspaceRoute.useRouteContext();
    const { workspaceId } = workspaceRoute.useParams();
    if (!api || !isUuid(workspaceId)) return <NotFound />;
    const renderLink = (project: ProjectItem) => (
      <Link
        to="/w/$workspaceId/p/$projectId"
        params={{ workspaceId, projectId: project.id }}
        className="block rounded-lg border border-line p-3 hover:border-accent"
      >
        <span className="font-medium">{project.name}</span>
        <span className="block font-mono text-xs text-muted">{project.id}</span>
      </Link>
    );
    return (
      <RequireToken api={api}>
        <Shell>
          <ProjectList client={api} workspaceId={workspaceId} renderLink={renderLink} />
          <Link to="/" className="text-sm text-muted underline">
            Volver al inicio
          </Link>
        </Shell>
      </RequireToken>
    );
  },
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId/p/$projectId",
  component: function ProjectScreen() {
    const { api, createService } = projectRoute.useRouteContext();
    const { workspaceId, projectId } = projectRoute.useParams();
    const navigate = useNavigate();
    if (!api || !isUuid(workspaceId) || !isUuid(projectId)) return <NotFound />;
    return (
      <RequireToken api={api}>
        <App
          key={`${workspaceId}/${projectId}`}
          {...(createService ? { createService } : {})}
          remote={{
            workspaceId,
            projectId,
            graphPort: api.graphPort,
            onClose: () => void navigate({ to: "/w/$workspaceId", params: { workspaceId } }),
          }}
        />
      </RequireToken>
    );
  },
});

const routeTree = rootRoute.addChildren([indexRoute, workspaceRoute, projectRoute]);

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
