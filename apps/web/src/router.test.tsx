import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import type { Finding, Graph } from "@infra-map/graph-schema";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api/client.ts";
import { createAppRouter } from "./router.tsx";
import { ANALYSIS_ID, failure, stubApi, stubPasskeys, type Routes } from "./test-api.ts";
import { createLocalService } from "./worker/service.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ANA = "aaaaaaaa-0000-4000-8000-000000000001";
const BEA = "bbbbbbbb-0000-4000-8000-000000000002";
const SECRET = "s".repeat(43);
const TOKEN = `im_${"t".repeat(43)}`;
const CODES = ["ABCD-0123-WXYZ-7777", "ABCD-0123-WXYZ-8888"];
const DATE = "2027-01-02T12:00:00.000Z";

function account(role = "owner") {
  return {
    user: { id: ANA, email: "ana@example.com", name: "Ana" },
    workspaces: [{ id: WS, name: "Equipo", role }],
  };
}

const MEMBERS = {
  items: [
    { userId: ANA, email: "ana@example.com", name: "Ana", role: "owner", since: DATE },
    { userId: BEA, email: "bea@example.com", name: null, role: "viewer", since: DATE },
  ],
};
const KEYS = {
  items: [{ id: ANA, name: "Mi Mac", backedUp: true, createdAt: DATE, lastUsedAt: null }],
  recoveryCodesLeft: 2,
};

function signedIn(extra: Routes = {}): Routes {
  return {
    "GET /auth/session": account(),
    [`GET /workspaces/${WS}/projects`]: { items: [{ id: PROJECT, name: "Nova Store" }] },
    [`GET /workspaces/${WS}/projects/${PROJECT}/graph`]: example,
    [`GET /workspaces/${WS}/members`]: MEMBERS,
    [`GET /workspaces/${WS}/invitations`]: { items: [] },
    [`GET /workspaces/${WS}/tokens`]: { items: [] },
    "GET /auth/passkeys": KEYS,
    ...extra,
  };
}

const SIGNED_OUT: Routes = { "GET /auth/session": failure(401) };

function renderAt(path: string) {
  // La ruta también va a `window.location`: el visor y los enlaces con `#` leen de ahí.
  history.replaceState(null, "", path);
  const router = createAppRouter(
    { api: createApiClient(), createService: createLocalService },
    createMemoryHistory({ initialEntries: [path] }),
  );
  render(<RouterProvider router={router} />);
  return router;
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  history.replaceState(null, "", "/");
  stubPasskeys();
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const LAST = `GET /workspaces/${WS}/projects/${PROJECT}/analyses?limit=1`;
const MINUTE_MS = 60_000;

/** Un aviso del mapa de ejemplo. */
const warning = (ruleId: string, message: string) => ({
  nodeId: "redis",
  lens: "security",
  severity: "warn",
  ruleId,
  message,
  location: { repo: "nova-web", path: "src/client.ts", line: 7 },
});
const fixes = (...items: object[]) => ({ enabled: true, items });

const taskPull = (state = "open") => ({
  number: 12,
  state,
  url: "https://github.com/nova/web/pull/12",
  checkedAt: DATE,
});

const projectHealth = (projectId: string, light: string | null, tasks = {}, newRules = false) => ({
  projectId,
  newRules,
  report: light === null ? null : { light, problemCount: 2, urgentCount: 1 },
  tasks: { open: 0, high: 0, review: 0, ...tasks },
});

/** Los mapas del historial (ADR-066). */
const rows = () =>
  within(screen.getByRole("list", { name: "Mapas guardados" })).getAllByRole("listitem");

describe("portada", () => {
  it("sin API, es solo el visor", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }),
      ),
    );
    renderAt("/");
    expect(
      await screen.findByRole("heading", { name: "Entiende cómo está hecho tu software" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Sesión" })).toBeNull();
  });

  it("con API ofrece entrar, o los enlaces de la sesión", async () => {
    stubApi(SIGNED_OUT);
    renderAt("/");
    const links = await screen.findAllByRole("link", { name: "Entrar" });
    // En la cabecera y en la bienvenida.
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/w", "/w"]);
  });

  it("salir cierra la sesión", async () => {
    const calls = stubApi(signedIn({ "POST /auth/logout": undefined }));
    renderAt("/");
    await screen.findByRole("link", { name: "Clientes" });
    click("Salir");
    expect(await screen.findAllByRole("link", { name: "Entrar" })).toHaveLength(2);
    expect(calls.map((call) => call.route)).toContain("POST /auth/logout");
  });
});

describe("dashboard (ADR-072)", () => {
  const CALM = /^No hay nada pendiente/;
  const SOL = "22222222-2222-4333-8444-555555555555";
  const SUMMARY = "GET /me/workspaces/summary";
  const HEALTH = `GET /workspaces/${WS}/health`;
  const urgentHealth = { items: [projectHealth(PROJECT, "red", { open: 1, high: 1 })] };
  const server = {
    [`GET /workspaces/${WS}/github/repositories`]: { enabled: true, items: [] },
    [`GET /workspaces/${WS}/jobs`]: { enabled: true, items: [] },
    [`GET /workspaces/${WS}/proposals`]: { enabled: true, projects: [], items: [] },
  };
  const two = {
    ...account(),
    workspaces: [
      { id: SOL, name: "Panadería Sol", role: "owner" },
      { id: WS, name: "Equipo", role: "owner" },
    ],
  };

  const PROJECTS = `GET /workspaces/${WS}/projects`;
  const JOBS = `GET /workspaces/${WS}/jobs`;

  it("dice qué atender, por qué, y suma lo de todos los clientes", async () => {
    stubApi(
      signedIn({
        "GET /auth/session": two,
        [SUMMARY]: { items: [workspaceSummary(SOL, 2), workspaceSummary(WS, 1, 1, 1)] },
        [`GET /workspaces/${SOL}/projects`]: {
          items: [
            { id: SOL, name: "Pedidos" },
            { id: "33333333-2222-4333-8444-555555555555", name: "Carta" },
          ],
        },
        [HEALTH]: urgentHealth,
        [JOBS]: {
          enabled: true,
          items: [
            {
              projectId: PROJECT,
              state: "done",
              unchanged: false,
              finishedAt: "2027-01-01T18:02:00.000Z",
            },
          ],
        },
      }),
    );
    renderAt("/");
    const first = await block("Requiere tu atención");
    const links = first.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([`/w/${WS}/p/${PROJECT}`]);
    expect(links[0]).toHaveTextContent(
      "UrgenteNova StoreEquipo · 2 problemas, 1 urgente · 1 tarea sin cerrar, de prioridad alta",
    );
    const totals = within(screen.getByRole("list", { name: "Cifras" })).getAllByRole("listitem");
    expect(totals.map((item) => item.textContent)).toEqual([
      "Urgentes1Proyectos que atender ya",
      "Tareas1Sin cerrar",
      "Proyectos3En todos los clientes",
      "Clientes2Con acceso",
    ]);
    const list = await block("Proyectos");
    const names = () => list.getAllByRole("rowheader").map((cell) => cell.textContent);
    expect(names()).toEqual(["Nova Store", "Pedidos", "Carta"]);
    expect(list.getByText(/1 ene 2027/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Urgentes ?1/ }));
    expect(names()).toEqual(["Nova Store"]);
    expect(list.getByRole("button", { name: "Urgentes · 1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("si no se sabe qué proyecto es, lleva a su cliente", async () => {
    stubApi(
      signedIn({ [SUMMARY]: { items: [workspaceSummary(WS, 3, 2)] }, [HEALTH]: failure(500) }),
    );
    renderAt("/");
    const first = await block("Requiere tu atención");
    expect(first.getByText(/^2 proyectos urgentes/)).toBeInTheDocument();
    expect(first.getByRole("link")).toHaveAttribute("href", `/w/${WS}`);
  });

  it("si no se sabe cómo van, no dice que no haya nada pendiente", async () => {
    stubApi(signedIn({ [SUMMARY]: failure(500) }));
    renderAt("/");
    await screen.findByRole("alert");
    expect(screen.queryByText(CALM)).toBeNull();
    expect(screen.queryByRole("list", { name: "Cifras" })).toBeNull();
  });

  it("si no se leen los proyectos de un cliente, lo dice", async () => {
    stubApi(
      signedIn({ [SUMMARY]: { items: [workspaceSummary(WS, 1)] }, [PROJECTS]: failure(500) }),
    );
    renderAt("/");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos leer los proyectos de Equipo.",
    );
    expect(screen.queryByText(CALM)).toBeNull();
  });

  it("sin nada pendiente lo dice, sin dar los proyectos por revisados", async () => {
    stubApi(signedIn({ [SUMMARY]: { items: [workspaceSummary(WS, 1)] } }));
    renderAt("/");
    expect(await screen.findByText(CALM)).toHaveTextContent(/qué falta por revisar/);
  });

  it("con varios clientes pregunta en cuál empezar; con uno, va directo", async () => {
    // La API se pregunta en el primer cliente del que se es dueño.
    stubApi(
      signedIn({
        ...server,
        ...Object.fromEntries(
          Object.entries(server).map(([route, value]) => [route.replace(WS, SOL), value]),
        ),
        "GET /auth/session": two,
        [SUMMARY]: { items: [] },
      }),
    );
    renderAt("/");
    click((await screen.findByRole("button", { name: "Revisar un proyecto" })).textContent);
    expect(screen.getByText("¿Para qué cliente?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Equipo" })).toHaveAttribute(
      "href",
      `/w/${WS}/repositorios`,
    );
    cleanup();
    stubApi(signedIn({ ...server, [SUMMARY]: { items: [] } }));
    renderAt("/");
    expect(await screen.findByRole("link", { name: /Crear un proyecto/ })).toHaveAttribute(
      "href",
      `/w/${WS}/nuevo`,
    );
  });

  it("quien no es dueño solo puede abrir un mapa o el ejemplo", async () => {
    stubApi(
      signedIn({
        ...server,
        "GET /auth/session": account("viewer"),
        [SUMMARY]: { items: [workspaceSummary(WS, 1)] },
      }),
    );
    renderAt("/");
    await screen.findByText(CALM);
    expect(screen.queryByText("Revisar un proyecto")).toBeNull();
    expect(screen.getByText("Abrir un mapa")).toBeInTheDocument();
  });

  it("desde un ejemplo, el dashboard lo cierra", async () => {
    stubApi(signedIn({ [SUMMARY]: { items: [workspaceSummary(WS, 1)] } }));
    renderAt("/");
    await screen.findByText(CALM);
    click("Ver un ejemplo");
    await screen.findByRole("button", { name: "Abrir otro" });
    // El historial de los tests es de memoria: la dirección real no cambia sola.
    history.replaceState(null, "", "/");
    fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
    expect(await screen.findByText(CALM)).toBeInTheDocument();
  });

  it("lo que requiere atención sale entero, sin recortar la lista", async () => {
    const ids = Array.from({ length: 8 }, (_, i) => PROJECT.replace(/.$/, String(i)));
    stubApi(
      signedIn({
        [SUMMARY]: { items: [workspaceSummary(WS, 8)] },
        [PROJECTS]: { items: ids.map((id, i) => ({ id, name: `Proyecto ${i}` })) },
        [`GET /workspaces/${WS}/health`]: {
          items: ids.map((projectId) => ({
            projectId,
            newRules: false,
            report: { light: "red", problemCount: 1, urgentCount: 1 },
            tasks: { open: 0, high: 0, review: 0 },
          })),
        },
      }),
    );
    renderAt("/");
    await screen.findAllByText("Proyecto 0");
    const attention = await block("Requiere tu atención");
    expect(attention.getAllByRole("listitem")).toHaveLength(8);
  });

  it("el menú encogido se amplía para preguntar el cliente", async () => {
    stubApi(
      signedIn({
        ...Object.fromEntries(
          Object.entries(server).map(([route, value]) => [route.replace(WS, SOL), value]),
        ),
        "GET /auth/session": two,
      }),
    );
    renderAt("/cuenta");
    fireEvent.click(await screen.findByRole("button", { name: "Encoger el menú" }));
    fireEvent.click(await screen.findByRole("button", { name: "Revisar un proyecto" }));
    expect(screen.getByText("¿Para qué cliente?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Encoger el menú" })).toBeInTheDocument();
  });

  it("el menú abre un ejemplo desde otra pantalla, y el dashboard lo cierra", async () => {
    stubApi(signedIn({ [SUMMARY]: { items: [workspaceSummary(WS, 1)] } }));
    renderAt("/cuenta");
    await screen.findByRole("heading", { name: "Mi cuenta" });
    click("Ver un ejemplo");
    await screen.findByRole("button", { name: "Abrir otro" });
    history.replaceState(null, "", "/");
    fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
    expect(await screen.findByText(CALM)).toBeInTheDocument();
  });

  it("el menú abre un archivo desde otra pantalla", async () => {
    stubApi(signedIn());
    renderAt("/w");
    const file = new File(["{}"], "roto.json", { type: "application/json" });
    fireEvent.change(await screen.findByLabelText("Abrir un mapa"), { target: { files: [file] } });
    expect(await screen.findByText(/roto\.json no es un graph\.json válido/)).toBeInTheDocument();
  });

  it("el menú abre el formulario de un cliente también estando ya en la lista", async () => {
    stubApi(
      signedIn({
        "GET /auth/session": {
          ...two,
          user: { ...account().user, canCreateWorkspaces: true },
        },
      }),
    );
    renderAt("/w");
    fireEvent.click(await screen.findByRole("link", { name: "Nuevo cliente" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull());
    fireEvent.click(screen.getByRole("link", { name: "Nuevo cliente" }));
    expect(await screen.findByRole("button", { name: "Cancelar" })).toBeInTheDocument();
  });
});

describe("rutas", () => {
  it.each(["/w/no-es-uuid", `/w/${WS}/p/x`, "/otra", `/w/${PROJECT}`, `/w/${PROJECT}/equipo`])(
    "%s no existe",
    async (path) => {
      stubApi(signedIn());
      renderAt(path);
      expect(
        await screen.findByRole("heading", { name: "Esta página no existe" }),
      ).toBeInTheDocument();
    },
  );

  it("un proyecto se abre con la vista de la URL", async () => {
    stubApi(signedIn());
    renderAt(`/w/${WS}/p/${PROJECT}?vista=nova&nodo=web`);
    expect(await screen.findByText(/^Nova Store · Analizado/)).toBeInTheDocument();
    expect(await screen.findByText("Nivel 2 · Contenedores")).toBeInTheDocument();
    expect(location.search).toBe("?vista=nova&nodo=web");
  });

  it("un fallo al abrir el proyecto se explica sin citar la respuesta", async () => {
    const graph = `GET /workspaces/${WS}/projects/${PROJECT}/graph`;
    stubApi(signedIn({ [graph]: failure(404) }));
    renderAt(`/w/${WS}/p/${PROJECT}`);
    expect(
      await screen.findByRole("heading", { name: "No se pudo abrir el proyecto" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/no tienes acceso o todavía no tiene ningún análisis/),
    ).toBeInTheDocument();
  });

  it("un proyecto que aún se analiza no enseña antes un error", async () => {
    const running = {
      projectId: PROJECT,
      state: "running",
      reason: "created",
      createdAt: "2027-01-02T12:00:00.000Z",
      startsAt: "2027-01-02T12:00:00.000Z",
      startedAt: "2027-01-02T12:00:00.000Z",
    };
    stubApi(
      signedIn({
        [`GET /workspaces/${WS}/projects/${PROJECT}/graph`]: failure(404),
        [`GET /workspaces/${WS}/jobs`]: { enabled: true, items: [running] },
      }),
    );
    let seen = "";
    const observer = new MutationObserver(() => (seen += document.body.textContent));
    observer.observe(document.body, { childList: true, subtree: true });
    renderAt(`/w/${WS}/p/${PROJECT}`);
    await screen.findByRole("heading", { name: "Estamos creando el mapa" });
    observer.disconnect();
    expect(seen).toContain("Abriendo el proyecto");
    expect(seen).not.toContain("No se pudo abrir");
  });
});

describe("entrar", () => {
  it("pide la llave en la misma dirección y sigue donde se quería ir", async () => {
    const routes: Routes = {
      ...signedIn(),
      ...SIGNED_OUT,
      "POST /auth/login/options": { challenge: "x" },
      "POST /auth/login": undefined,
    };
    const calls = stubApi(routes);
    renderAt(`/w/${WS}`);
    await screen.findByRole("heading", { name: "Entrar" });
    routes["GET /auth/session"] = account();
    click("Entrar con mi llave");
    expect(await screen.findByRole("link", { name: "Nova Store" })).toBeInTheDocument();
    const login = calls.find((call) => call.route === "POST /auth/login");
    expect(login?.body).toStrictEqual({ credential: { id: "llave" } });
  });

  it("desde el enlace de entrar lleva al dashboard", async () => {
    const routes: Routes = {
      ...signedIn(),
      ...SIGNED_OUT,
      "POST /auth/login/options": { challenge: "x" },
      "POST /auth/login": undefined,
    };
    stubApi(routes);
    renderAt("/w");
    await screen.findByRole("heading", { name: "Entrar" });
    routes["GET /auth/session"] = account();
    click("Entrar con mi llave");
    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("cancelar o una llave desconocida se explican", async () => {
    const routes = {
      ...SIGNED_OUT,
      "POST /auth/login/options": { challenge: "x" },
      "POST /auth/login": failure(401),
    };
    stubApi(routes);
    renderAt("/w");
    await screen.findByRole("heading", { name: "Entrar" });
    click("Entrar con mi llave");
    expect(await screen.findByText(/No reconocemos esa llave/)).toBeInTheDocument();
    stubPasskeys({ cancel: true });
    click("Entrar con mi llave");
    expect(await screen.findByText(/No se completó/)).toBeInTheDocument();
  });

  it("si la sesión termina, vuelve a pedir entrar", async () => {
    stubApi(signedIn({ [`GET /workspaces/${WS}/projects`]: failure(401) }));
    renderAt(`/w/${WS}`);
    expect(await screen.findByRole("heading", { name: "Entrar" })).toBeInTheDocument();
  });

  it("si la API falla, se puede reintentar", async () => {
    const routes: Routes = { "GET /auth/session": failure(500) };
    stubApi(routes);
    renderAt("/w");
    await screen.findByRole("heading", { name: "No se pudo comprobar tu sesión" });
    Object.assign(routes, signedIn());
    click("Reintentar");
    expect(await screen.findByRole("link", { name: /Equipo/ })).toBeInTheDocument();
  });
});

describe("invitación", () => {
  const invited: Routes = {
    "PUT /auth/invitation": undefined,
    "GET /auth/invitation": {
      email: "ana@example.com",
      workspace: { name: "Equipo" },
      role: "editor",
    },
  };

  it("quita el secreto de la URL, crea la cuenta y enseña los códigos antes de seguir", async () => {
    const routes: Routes = {
      ...signedIn(),
      ...invited,
      ...SIGNED_OUT,
      "POST /auth/signup/options": { challenge: "x" },
      "POST /auth/signup": { workspaceId: WS, recoveryCodes: CODES },
    };
    const calls = stubApi(routes);
    renderAt(`/invitacion#${SECRET}`);
    fireEvent.change(await screen.findByLabelText("Tu nombre (opcional)"), {
      target: { value: " Ana " },
    });
    expect(location.href).not.toContain(SECRET);
    expect(document.body.innerHTML).not.toContain(SECRET);
    routes["GET /auth/session"] = account();
    click("Crear mi cuenta");
    expect(await screen.findByLabelText("Tus códigos nuevos")).toHaveTextContent(CODES[0]!);
    expect(calls.find((call) => call.route === "PUT /auth/invitation")?.body).toStrictEqual({
      secret: SECRET,
    });
    expect(calls.find((call) => call.route === "POST /auth/signup")?.body).toMatchObject({
      name: "Ana",
      credential: { id: "llave" },
    });
    click("Ya los he guardado");
    expect(await screen.findByRole("link", { name: "Nova Store" })).toBeInTheDocument();
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it("con sesión, se acepta con esa cuenta", async () => {
    const accept = "POST /auth/invitation/accept";
    stubApi(signedIn({ ...invited, [accept]: { workspaceId: WS } }));
    renderAt("/invitacion");
    fireEvent.click(await screen.findByRole("button", { name: "Aceptar como ana@example.com" }));
    expect(await screen.findByRole("link", { name: "Nova Store" })).toBeInTheDocument();
  });

  it.each(["#corto", `#${SECRET}`])("un enlace que no vale (%s) lo dice", async (hash) => {
    stubApi({ ...SIGNED_OUT, "PUT /auth/invitation": undefined });
    renderAt(`/invitacion${hash}`);
    expect(await screen.findByText(/La invitación no vale/)).toBeInTheDocument();
  });
});

describe("recuperar", () => {
  it("rellena el código del enlace, lo quita de la URL y lleva a la cuenta", async () => {
    const routes: Routes = { ...signedIn(), ...SIGNED_OUT, "POST /auth/recovery": undefined };
    const calls = stubApi(routes);
    renderAt(`/recuperar#${CODES[0]}`);
    expect(await screen.findByLabelText("Código")).toHaveValue(CODES[0]);
    expect(location.hash).toBe("");
    routes["GET /auth/session"] = account();
    click("Entrar con el código");
    expect(await screen.findByRole("heading", { name: "Mi cuenta" })).toBeInTheDocument();
    expect(calls.find((call) => call.route === "POST /auth/recovery")?.body).toStrictEqual({
      code: CODES[0],
    });
  });

  it("un código usado se explica", async () => {
    stubApi({ ...SIGNED_OUT, "POST /auth/recovery": failure(401) });
    renderAt("/recuperar");
    fireEvent.change(await screen.findByLabelText("Código"), { target: { value: "x" } });
    click("Entrar con el código");
    expect(await screen.findByText("El código no vale o ya se usó.")).toBeInTheDocument();
  });
});

describe("mi cuenta", () => {
  it("si hace rato que se entró, pide la llave antes de añadir otra", async () => {
    const routes = signedIn({
      "POST /auth/passkeys/options": failure(403, "recent_login_required"),
      "POST /auth/passkeys": undefined,
      "POST /auth/login/options": { challenge: "x" },
      "POST /auth/login": undefined,
    });
    const calls = stubApi(routes);
    renderAt("/cuenta");
    fireEvent.click(await screen.findByRole("button", { name: "Añadir una llave" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await screen.findByText("Listo. Repite lo que querías hacer.");
    routes["POST /auth/passkeys/options"] = { challenge: "x" };
    click("Añadir una llave");
    await vi.waitFor(() =>
      expect(calls.map((call) => call.route)).toContain("POST /auth/passkeys"),
    );
  });

  it("borrar pregunta antes, y la última llave no se borra", async () => {
    const calls = stubApi(
      signedIn({ [`DELETE /auth/passkeys/${ANA}`]: failure(409, "last_passkey") }),
    );
    renderAt("/cuenta");
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Mi Mac" }));
    expect(calls.some((call) => call.route.startsWith("DELETE"))).toBe(false);
    click("Sí, borrar Mi Mac");
    expect(await screen.findByText(/Es tu única llave/)).toBeInTheDocument();
  });

  it("los códigos nuevos se enseñan una vez", async () => {
    stubApi(signedIn({ "POST /auth/recovery-codes": { recoveryCodes: CODES } }));
    renderAt("/cuenta");
    fireEvent.click(await screen.findByRole("button", { name: "Crear códigos nuevos" }));
    expect(await screen.findByLabelText("Tus códigos nuevos")).toHaveTextContent(CODES[1]!);
    click("Ya los he guardado");
    expect(screen.queryByLabelText("Tus códigos nuevos")).toBeNull();
  });
});

const workspaceSummary = (
  workspaceId: string,
  projectCount: number,
  urgentCount = 0,
  openTasks = 0,
) => ({
  workspaceId,
  projectCount,
  urgentCount,
  openTasks,
});

/** Las cifras y el rol de un cliente en su tabla. */
const cells = (row: HTMLElement | undefined) =>
  within(row!)
    .getAllByRole("cell")
    .slice(1)
    .map((cell) => cell.textContent);

/** Un bloque del resumen, y un texto suyo. */
const block = async (name: string) => within(await screen.findByRole("region", { name }));
const blockText = async (name: string, value: RegExp | string) =>
  (await block(name)).findByText(value);

describe("el resumen de un proyecto (ADR-069)", () => {
  const PATH = `/w/${WS}/p/${PROJECT}`;
  const IN_PROJECT = `GET /workspaces/${WS}/projects/${PROJECT}`;
  const EMPTY: Routes = Object.fromEntries(
    ["tasks", "analyses?limit=200", "reviews", "deliveries"].map((path) => [
      `${IN_PROJECT}/${path}`,
      { items: [] },
    ]),
  );
  const base = JSON.parse(example) as Graph;
  const graphWith = (more: Partial<Graph>) => ({
    [`${IN_PROJECT}/graph`]: JSON.stringify({ ...base, ...more }),
  });
  const complete: Graph["coverage"] = { complete: true, languages: [], gaps: [] };

  it("es lo primero que se ve y lleva a las demás pantallas", async () => {
    stubApi(signedIn(EMPTY));
    renderAt(PATH);
    const project = await block("Qué es este proyecto");
    expect(project.getByText("Tienda web, Panel admin")).toBeInTheDocument();
    expect(project.getByText("API principal, Worker de pedidos")).toBeInTheDocument();
    expect(location.search).toBe("");
    for (const [name, tab] of [
      ["Ver el informe", "Informe"],
      ["Ver el mapa", "Mapa"],
      ["Ver las tareas", "Tareas"],
      ["Ver los cambios", "Cambios"],
    ] as const) {
      click(name);
      expect(screen.getByRole("button", { name: tab, pressed: true })).toHaveFocus();
      click("Resumen");
    }
    expect((await block("Entregas")).getByRole("link")).toHaveAttribute("href", `${PATH}/entregas`);
  });

  it.each([
    [
      "rojo",
      [{ ...warning("security/jwt-hardcoded-secret", "x"), severity: "error" }],
      complete,
      /^Encontramos 1 problema, 1 urgente$/,
    ],
    [
      "amarillo",
      [warning("security/cookie-without-secure", "x")],
      complete,
      /^Encontramos 1 problema, sin urgencia$/,
    ],
    ["verde", [], complete, /^Sin avisos con las reglas actuales$/],
    ["gris", [], undefined, /^Sin avisos, pero no sabemos qué se revisó$/],
  ])("en %s, dice el estado y lo que no se revisa", async (_, findings, coverage, title) => {
    const { coverage: _old, ...graph } = base;
    const analysis = { ...graph.analysis, rules: ALERT_RULE_IDS.map(ruleMark) };
    const map = JSON.stringify({ ...graph, analysis, findings, ...(coverage && { coverage }) });
    stubApi(signedIn({ ...EMPTY, [`${IN_PROJECT}/graph`]: map }));
    renderAt(PATH);
    const status = await block("Estado del proyecto");
    expect(status.getByRole("heading")).toHaveTextContent(title);
    expect(status.getByText(/^Infra Map no revisa las dependencias/)).toBeInTheDocument();
  });

  it("dice lo que no se detectó, y que hay base de datos si solo se ven tablas (ADR-070)", async () => {
    const main = { id: "app", name: "Tienda", kind: "system", level: 1 } as const;
    const api = { id: "api", parentId: "app", name: "API", kind: "backend", level: 2 } as const;
    const table = { id: "t", parentId: "api", name: "pedidos", kind: "table", level: 3 } as const;
    const map = graphWith({ nodes: [main, api, table], edges: [], findings: [], layout: {} });
    stubApi(signedIn({ ...EMPTY, ...map }));
    renderAt(PATH);
    const project = await block("Qué es este proyecto");
    expect(project.getByText("Detectada, sin saber cuál (1 tabla)")).toBeInTheDocument();
    // Frontend, nube, otros servicios y tecnologías.
    expect(project.getAllByText("No detectado")).toHaveLength(4);
  });

  it("un mapa de antes de las reglas de ahora pide analizarlo de nuevo (ADR-070)", async () => {
    const languages = [{ name: "SQL (migraciones)", files: 2, status: "manifest-only" as const }];
    const coverage = { ...complete, languages };
    stubApi(signedIn({ ...EMPTY, ...graphWith({ findings: [], coverage }) }));
    renderAt(PATH);
    const status = await block("Estado del proyecto");
    expect(status.getByRole("heading")).toHaveTextContent(
      "Sin avisos, pero falta buscar con las reglas actuales",
    );
    expect(status.getByText("No se analiza a fondo: SQL (migraciones).")).toBeInTheDocument();
    click("Ver el informe");
    expect(await screen.findByText(/^No consta qué se buscó/)).toBeInTheDocument();
    expect(screen.queryByText("Conexiones que no comprueban el certificado")).toBeNull();
    click("Mapa");
    expect(await screen.findByText(/^No se analiza a fondo: SQL/)).toBeInTheDocument();
    expect(screen.queryByText("Se entendió todo el código encontrado.")).toBeNull();
  });

  it("enseña solo los tres primeros problemas y dice cuántos quedan", async () => {
    const findings = [
      "security/cookie-without-secure",
      "security/cookie-without-httponly",
      "security/tls-verification-disabled",
      "security/env-file",
      "security/jwt-hardcoded-secret",
    ].map((ruleId) => warning(ruleId, ruleId)) as Finding[];
    stubApi(signedIn({ ...EMPTY, ...graphWith({ findings }) }));
    renderAt(PATH);
    const first = await block("Qué hacer primero");
    expect(first.getAllByRole("listitem")).toHaveLength(3);
    expect(first.getByText(/^Además, /)).toHaveTextContent("Además, 2 problemas más.");
  });

  it("dice que no hay nada solo cuando lo sabe", async () => {
    stubApi(signedIn({ ...EMPTY, [`${IN_PROJECT}/tasks`]: failure(500) }));
    renderAt(PATH);
    expect(await (await block("Tareas")).findByRole("alert")).toBeInTheDocument();
    expect((await block("Tareas")).queryByText("Ninguna sin cerrar.")).toBeNull();
    const reviews = await block("Informe de revisión");
    expect(await reviews.findByText("Todavía no hay ninguno cerrado.")).toBeInTheDocument();
    expect(reviews.getByRole("link", { name: "Preparar la revisión" })).toBeInTheDocument();
    expect(
      await (await block("Entregas")).findByText("Todavía no hay ninguna."),
    ).toBeInTheDocument();
  });

  it("resume las tareas, los cambios y los últimos informes", async () => {
    const report = (version: number) => ({ id: BEA, version, createdAt: DATE, author: "Ana" });
    const map = { id: ANALYSIS_ID, createdAt: DATE, commitSha: null, analyzerVersion: null };
    const changes = {
      nodesAdded: 2,
      nodesRemoved: 0,
      nodesChanged: 0,
      edgesAdded: 0,
      edgesRemoved: 0,
      problemsAdded: 0,
      problemsRemoved: 1,
    };
    stubApi(
      signedIn({
        ...EMPTY,
        "GET /auth/session": account("viewer"),
        [`${IN_PROJECT}/analyses?limit=200`]: {
          items: [
            { ...map, report: null, changes },
            { ...map, id: ANA, report: null, changes: null },
          ],
        },
        [`${IN_PROJECT}/reviews`]: { items: [report(2), report(1)] },
        [`${IN_PROJECT}/deliveries`]: { items: [report(3)] },
      }),
    );
    renderAt(PATH);
    expect(await blockText("Tareas", "Ninguna sin cerrar.")).toBeInTheDocument();
    expect(
      await blockText("Desde el mapa anterior", "2 piezas nuevas, 1 aviso menos"),
    ).toBeInTheDocument();
    expect(await blockText("Informe de revisión", /^Versión 2, del /)).toBeInTheDocument();
    expect(await blockText("Informe de revisión", "Ver las revisiones")).toBeInTheDocument();
    expect(await blockText("Entregas", /^Versión 3, del /)).toBeInTheDocument();
  });
});

describe("las entregas (ADR-065)", () => {
  const PATH = `/w/${WS}/p/${PROJECT}/entregas`;
  const LIST = `GET /workspaces/${WS}/projects/${PROJECT}/deliveries`;
  const HANDOVER = {
    [`GET /workspaces/${WS}/projects/${PROJECT}/handover`]: { steps: [], accounts: [] },
  };

  it("un dueño puede preparar una", async () => {
    stubApi(signedIn({ [LIST]: { items: [] }, ...HANDOVER }));
    renderAt(PATH);
    expect(await screen.findByRole("button", { name: "Preparar entrega" })).toBeInTheDocument();
  });

  it("un editor solo las lee", async () => {
    stubApi(
      signedIn({ "GET /auth/session": account("editor"), [LIST]: { items: [] }, ...HANDOVER }),
    );
    renderAt(PATH);
    await screen.findByText("Todavía no hay ninguna.");
    expect(screen.queryByRole("button", { name: "Preparar entrega" })).toBeNull();
  });
});

describe("las revisiones (ADR-068)", () => {
  const PATH = `/w/${WS}/p/${PROJECT}/revisiones`;
  const LIST = `GET /workspaces/${WS}/projects/${PROJECT}/reviews`;

  it("solo un dueño puede preparar una", async () => {
    stubApi(signedIn({ [LIST]: { items: [] } }));
    renderAt(PATH);
    expect(await screen.findByRole("button", { name: "Preparar informe" })).toBeInTheDocument();
  });

  it("un editor solo las lee", async () => {
    stubApi(signedIn({ "GET /auth/session": account("editor"), [LIST]: { items: [] } }));
    renderAt(PATH);
    await screen.findByText("Todavía no hay ninguna.");
    expect(screen.queryByRole("button", { name: "Preparar informe" })).toBeNull();
  });
});

describe("un workspace por cliente (ADR-065)", () => {
  const SOL = "22222222-2222-4333-8444-555555555555";
  const two = (canCreateWorkspaces: boolean) => ({
    user: { ...account().user, canCreateWorkspaces },
    workspaces: [
      { id: WS, name: "Equipo", role: "owner" },
      { id: SOL, name: "Panadería Sol", role: "editor" },
    ],
  });

  it("pone primero a quien tiene algo urgente y dice cómo va cada uno", async () => {
    stubApi(
      signedIn({
        "GET /auth/session": two(false),
        "GET /me/workspaces/summary": {
          items: [workspaceSummary(WS, 0), workspaceSummary(SOL, 3, 1, 2)],
        },
      }),
    );
    renderAt("/w");
    await screen.findByText("3 proyectos · 1 proyecto urgente · 2 tareas sin cerrar");
    const [, sol, team] = screen.getAllByRole("row");
    expect(sol).toHaveTextContent(/^Panadería SolUrgente/);
    expect(cells(sol)).toEqual(["3", "1", "2", "Editor"]);
    expect(team).toHaveTextContent(/^EquipoSin proyectos/);
    expect(cells(team)).toEqual(["0", "0", "0", "Dueño"]);
    expect(screen.queryByRole("button", { name: "Crear" })).toBeNull();
  });

  it("si no se sabe cómo van, la lista sale igual", async () => {
    stubApi(
      signedIn({ "GET /auth/session": two(false), "GET /me/workspaces/summary": failure(500) }),
    );
    renderAt("/w");
    expect(await screen.findByRole("link", { name: /Equipo/ })).toHaveAttribute("href", `/w/${WS}`);
    // Sin el dato no se dice que no haya urgencias.
    expect(screen.queryByText("Sin urgencias")).toBeNull();
  });

  it("con permiso crea uno y lo abre", async () => {
    const routes = signedIn({
      "GET /auth/session": two(true),
      "GET /me/workspaces/summary": { items: [] },
      "POST /me/workspaces": { id: SOL, name: "Panadería Sol" },
      [`GET /workspaces/${SOL}/projects`]: { items: [] },
    });
    const calls = stubApi(routes);
    const router = renderAt("/w");
    fireEvent.click(await screen.findByRole("button", { name: "Nuevo cliente" }));
    type("Nombre del cliente", " Panadería Sol ");
    click("Crear");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/w/${SOL}`));
    expect(calls.find((call) => call.route === "POST /me/workspaces")?.body).toEqual({
      name: "Panadería Sol",
    });
  });

  it("un dueño le cambia el nombre", async () => {
    const calls = stubApi(signedIn({ [`PATCH /workspaces/${WS}`]: undefined }));
    renderAt(`/w/${WS}/equipo`);
    await screen.findByRole("heading", { name: "Nombre del cliente" });
    expect(screen.getByRole("button", { name: "Cambiar el nombre" })).toBeDisabled();
    type("Nombre nuevo", "Panadería Luna");
    click("Cambiar el nombre");
    await vi.waitFor(() =>
      expect(calls.find((call) => call.route === `PATCH /workspaces/${WS}`)?.body).toEqual({
        name: "Panadería Luna",
      }),
    );
  });
});

describe("workspace sin proyectos", () => {
  const empty = { [`GET /workspaces/${WS}/projects`]: { items: [] } };

  it("explica qué falta y abre un mapa de ejemplo", async () => {
    stubApi(signedIn(empty));
    renderAt(`/w/${WS}`);
    const link = await screen.findByRole("link", { name: "Ver un mapa de ejemplo" });
    expect(link).toHaveAttribute("href", "/?ejemplo=nova-store&pantalla=mapa");
    expect(screen.getByRole("link", { name: /Cómo subir un análisis/ })).toBeInTheDocument();
  });

  it("a un lector no le ofrece subir nada", async () => {
    stubApi(signedIn({ ...empty, "GET /auth/session": account("viewer") }));
    renderAt(`/w/${WS}`);
    expect(await screen.findByText(/en cuanto alguien de tu equipo lo suba/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Cómo subir un análisis/ })).toBeNull();
  });
});

/** Los textos completos y las acciones de un proyecto están en su detalle (ADR-074). */
const openDetail = async (name = "Nova Store") =>
  fireEvent.click(await screen.findByRole("button", { name: `Detalle de ${name}` }));

describe("borrar un proyecto", () => {
  const DELETE = `DELETE /workspaces/${WS}/projects/${PROJECT}`;

  it("pide escribir el nombre y luego lo quita de la lista", async () => {
    const answers = signedIn({ [DELETE]: undefined });
    const calls = stubApi(answers);
    renderAt(`/w/${WS}`);
    await openDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Nova Store" }));
    const field = screen.getByLabelText(/Escribe el nombre/);
    const confirm = screen.getByRole("button", { name: "Borrar para siempre" });
    fireEvent.change(field, { target: { value: "nova" } });
    expect(confirm).toBeDisabled();
    fireEvent.submit(field);
    expect(calls.map((call) => call.route)).not.toContain(DELETE);
    fireEvent.change(field, { target: { value: "Nova Store" } });
    answers[`GET /workspaces/${WS}/projects`] = { items: [] };
    fireEvent.click(confirm);
    expect(await screen.findByText("Aquí aún no hay ningún mapa")).toBeInTheDocument();
    expect(calls.map((call) => call.route)).toContain(DELETE);
  });

  it("si falla, lo explica y el proyecto sigue", async () => {
    stubApi(signedIn({ [DELETE]: failure(500) }));
    renderAt(`/w/${WS}`);
    await openDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Borrar Nova Store" }));
    fireEvent.change(screen.getByLabelText(/Escribe el nombre/), {
      target: { value: "Nova Store" },
    });
    click("Borrar para siempre");
    expect(await screen.findByRole("alert")).toHaveTextContent("La API ha fallado");
    expect(screen.getByRole("link", { name: "Nova Store" })).toBeInTheDocument();
    click("Cancelar");
    expect(screen.queryByLabelText(/Escribe el nombre/)).toBeNull();
  });

  it("quien no es dueño no puede", async () => {
    stubApi(signedIn({ "GET /auth/session": account("editor") }));
    renderAt(`/w/${WS}`);
    await openDetail();
    await screen.findByRole("link", { name: "Nova Store" });
    expect(screen.queryByRole("button", { name: "Borrar Nova Store" })).toBeNull();
  });
});

const jobs = (...items: object[]) => ({ enabled: true, items });

const openPieceForm = async () =>
  fireEvent.click(await screen.findByRole("button", { name: "Añadir pieza" }));

describe("análisis en segundo plano", () => {
  const JOBS = `GET /workspaces/${WS}/jobs`;
  const REQUEST = `POST /workspaces/${WS}/projects/${PROJECT}/jobs`;
  const GRAPH = `GET /workspaces/${WS}/projects/${PROJECT}/graph`;
  const job = (state: string, extra = {}) => ({
    projectId: PROJECT,
    state,
    error: null,
    unchanged: false,
    createdAt: DATE,
    startsAt: state === "queued" ? "2026-01-02T12:00:00.000Z" : null,
    finishedAt: state === "queued" || state === "running" ? null : DATE,
    ...extra,
  });
  const GITHUB = {
    [`GET /workspaces/${WS}/github/repositories`]: {
      enabled: true,
      items: [
        {
          id: ANA,
          githubId: 1,
          fullName: "nova/store",
          access: "ok",
          project: { id: PROJECT, name: "Nova Store" },
          connectedAt: DATE,
        },
      ],
    },
  };

  it("se pide con un botón y el estado se pone al día solo", async () => {
    const answers = signedIn({ ...GITHUB, [JOBS]: jobs(), [REQUEST]: undefined });
    const calls = stubApi(answers);
    renderAt(`/w/${WS}`);
    await openDetail();
    const button = await screen.findByRole("button", { name: "Analizar ahora: Nova Store" });
    answers[JOBS] = jobs(job("running"));
    fireEvent.click(button);
    expect(await screen.findByText("Analizando el código…")).toBeInTheDocument();
    expect(calls.map((call) => call.route)).toContain(REQUEST);
    expect(screen.queryByRole("button", { name: /Analizar/ })).toBeNull();
    answers[JOBS] = jobs(job("done"));
    expect(await screen.findByText(/Mapa actualizado/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analizar de nuevo: Nova Store" })).toBeEnabled();
  }, 10_000);

  it("durante el descanso dice cuándo se analizará y deja adelantarlo", async () => {
    const startsAt = new Date(Date.now() + 4 * 60_000).toISOString();
    const answers = signedIn({
      ...GITHUB,
      [JOBS]: jobs(job("queued", { startsAt })),
      [REQUEST]: undefined,
    });
    const calls = stubApi(answers);
    renderAt(`/w/${WS}`);
    await openDetail();
    expect(await screen.findByText(/Hay cambios en el código/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Analizar ahora: Nova Store" }));
    await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(REQUEST));
  });

  it("sin permiso en GitHub, un dueño ve cómo volver a conectar", async () => {
    const path = `GET /workspaces/${WS}/github/repositories`;
    const [item] = GITHUB[path]!.items;
    const lost = { [path]: { enabled: true, items: [{ ...item, access: "removed" }] } };
    stubApi(signedIn({ ...lost, [JOBS]: jobs(job("done")) }));
    renderAt(`/w/${WS}`);
    await openDetail();
    expect(await screen.findByText(/nos quitaron el permiso/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver a conectar" })).toHaveAttribute(
      "href",
      `/w/${WS}/repositorios`,
    );
    expect(screen.queryByRole("button", { name: /Analizar/ })).toBeNull();
  });

  describe("con un mapa abierto", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("avisa de que hay uno nuevo y no lo cambia hasta que se pide", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const answers = signedIn({ [GRAPH]: example, [LAST]: { items: [{ id: ANA }] } });
      const calls = stubApi(answers);
      const opened = () => calls.filter((call) => call.route === GRAPH).length;
      renderAt(`/w/${WS}/p/${PROJECT}`);
      await screen.findByRole("button", { name: "Informe" });
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      expect(screen.queryByText(/un mapa más nuevo/)).toBeNull();

      answers[LAST] = { items: [{ id: BEA }] };
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      expect(await screen.findByText(/un mapa más nuevo/)).toBeInTheDocument();
      expect(opened()).toBe(1);
      click("Ver el mapa nuevo");
      await vi.waitFor(() => expect(opened()).toBe(2));
      await screen.findByRole("button", { name: "Informe" });
      expect(screen.queryByText(/un mapa más nuevo/)).toBeNull();
    });
  });

  it("un fallo se explica y se puede reintentar", async () => {
    stubApi(signedIn({ ...GITHUB, [JOBS]: jobs(job("failed", { error: "no_access" })) }));
    renderAt(`/w/${WS}`);
    await openDetail();
    expect(await screen.findByText(/GitHub ya no nos deja leer/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar: Nova Store" })).toBeInTheDocument();
  });

  it("un lector ve el estado, sin botones", async () => {
    const session = { "GET /auth/session": account("viewer") };
    stubApi(signedIn({ ...GITHUB, ...session, [JOBS]: jobs(job("done", { unchanged: true })) }));
    renderAt(`/w/${WS}`);
    await openDetail();
    expect(await screen.findByText(/ni el código ni las reglas han cambiado/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Analizar/ })).toBeNull();
  });

  it("sin repositorio, o si la API no analiza, no se ofrece", async () => {
    const off = { enabled: false, items: [] };
    const calls = stubApi(signedIn({ ...GITHUB, [JOBS]: off }));
    renderAt(`/w/${WS}`);
    await openDetail();
    await screen.findByRole("link", { name: "Repositorios de GitHub" });
    await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(JOBS));
    expect(screen.queryByRole("button", { name: /Analizar/ })).toBeNull();
  });

  it("un proyecto sin mapa se abre solo cuando termina su análisis", async () => {
    const answers = signedIn({ ...GITHUB, [JOBS]: jobs(job("queued")), [GRAPH]: failure(404) });
    stubApi(answers);
    renderAt(`/w/${WS}/p/${PROJECT}`);
    expect(await screen.findByText(/En espera/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    answers[JOBS] = jobs(job("done"));
    answers[GRAPH] = example;
    const report = await screen.findByRole("button", { name: "Informe" }, { timeout: 5000 });
    expect(report).toBeInTheDocument();
  }, 10_000);

  const RUN = "https://github.com/nova/store/actions/runs/9";
  const check = (name: string, state: string) => ({ id: 1, name, state, at: DATE, url: RUN });

  describe("comprobaciones de GitHub (ADR-059)", () => {
    const CHECKS = `GET /workspaces/${WS}/checks`;
    const UPDATE = `POST /workspaces/${WS}/projects/${PROJECT}/checks`;
    const checked = (checks: object[], allowed = true) => ({
      enabled: true,
      items: [{ projectId: PROJECT, allowed, checkedAt: DATE, checks }],
    });

    it.each<[RegExp, object[]]>([
      [/^Las comprobaciones pasaron\. Mirado: /, [check("CI", "ok")]],
      [/^Falló «CI» en GitHub/, [check("CI", "failed"), check("Web", "ok")]],
      [/^Fallaron «A», «B» y 1 más/, ["A", "B", "C"].map((name) => check(name, "failed"))],
      [/^Comprobando el último cambio…/, [check("CI", "running"), check("Web", "ok")]],
      [/^No terminó «CI»/, [check("CI", "stopped")]],
      [/^Este proyecto no tiene comprobaciones/, []],
    ])("dice %s", async (text, checks) => {
      stubApi(signedIn({ ...GITHUB, [JOBS]: jobs(), [CHECKS]: checked(checks) }));
      renderAt(`/w/${WS}`);
      await openDetail();
      const status = await screen.findByText(
        (_text, node) => node?.getAttribute("role") === "status" && text.test(node.textContent),
      );
      expect(status).toBeInTheDocument();
    });

    it("enlaza lo que falló y se actualiza con un botón", async () => {
      const answers = signedIn({
        ...GITHUB,
        [JOBS]: jobs(),
        [CHECKS]: checked([check("CI", "failed")]),
        [UPDATE]: undefined,
      });
      const calls = stubApi(answers);
      renderAt(`/w/${WS}`);
      await openDetail();
      expect(await screen.findByRole("link", { name: "Ver en GitHub" })).toHaveAttribute(
        "href",
        RUN,
      );
      answers[CHECKS] = checked([check("CI", "ok")]);
      fireEvent.click(
        screen.getByRole("button", { name: "Actualizar comprobaciones: Nova Store" }),
      );
      expect(await screen.findByText("Las comprobaciones pasaron.")).toBeInTheDocument();
      expect(calls.map((call) => call.route)).toContain(UPDATE);
    });

    const UNAPPROVED = { ...GITHUB, [JOBS]: jobs(), [CHECKS]: checked([], false) };

    it("sin el permiso, un dueño ve cómo aprobarlo", async () => {
      stubApi(signedIn(UNAPPROVED));
      renderAt(`/w/${WS}`);
      await openDetail();
      expect(await screen.findByRole("link", { name: "Aprobar en GitHub" })).toBeInTheDocument();
    });

    it("sin el permiso, un lector lo sabe pero no ve enlaces ni botones", async () => {
      stubApi(signedIn({ ...UNAPPROVED, "GET /auth/session": account("viewer") }));
      renderAt(`/w/${WS}`);
      await openDetail();
      expect(await screen.findByText(/falta aprobar un permiso/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Aprobar en GitHub" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Actualizar/ })).toBeNull();
    });

    it("se ve arriba del mapa, y un enlace que no es web no se pinta", async () => {
      // oxlint-disable-next-line no-script-url -- es lo que se comprueba
      const bad = { ...check("CI", "failed"), url: "javascript:alert(1)" };
      stubApi(signedIn({ ...GITHUB, [GRAPH]: example, [CHECKS]: checked([bad]) }));
      renderAt(`/w/${WS}/p/${PROJECT}`);
      expect(await screen.findByText("Falló «CI» en GitHub.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Ver en GitHub" })).toBeNull();
    });
  });

  describe("corregir el mapa (ADR-060)", () => {
    const EDITING = `GET /workspaces/${WS}/proposals`;
    const PROPOSE = `POST /workspaces/${WS}/projects/${PROJECT}/proposals`;
    const REFRESH = `${PROPOSE}/refresh`;
    const PULL = "https://github.com/nova/store/pull/12";
    const editing = (items: object[] = [], projects = [PROJECT]) => ({
      enabled: true,
      projects,
      items,
    });
    const proposal = (state: string, extra = {}) => ({
      projectId: PROJECT,
      state,
      url: PULL,
      edits: [{ id: "web", name: "Tienda" }],
      checks: [],
      author: "Bea",
      createdAt: DATE,
      checkedAt: DATE,
      ...extra,
    });
    const answersWith = (value: object, extra: Routes = {}) =>
      signedIn({ ...GITHUB, [GRAPH]: example, [EDITING]: value, ...extra });
    const openNode = (node: string) => renderAt(`/w/${WS}/p/${PROJECT}?vista=nova&nodo=${node}`);

    it("junta los cambios, enseña el antes y el después y los propone", async () => {
      const answers = answersWith(editing(), { [PROPOSE]: undefined, [REFRESH]: undefined });
      const calls = stubApi(answers);
      openNode("web");
      const edit = await screen.findByRole("button", { name: /^Editar / });
      const before = edit.getAttribute("aria-label")?.replace("Editar ", "") ?? "";
      fireEvent.click(edit);
      click("Guardar cambio");
      expect(screen.getByRole("alert")).toHaveTextContent("No has cambiado nada");
      type("Nombre", " Tienda ");
      click("Guardar cambio");
      const summary = await screen.findByRole("region", { name: "1 cambio sin proponer" });
      expect(within(summary).getByText(before, { selector: "del" })).toBeInTheDocument();
      expect(within(summary).getByText("Tienda", { selector: "ins" })).toBeInTheDocument();
      answers[EDITING] = editing([proposal("open")]);
      click("Proponer cambio");
      expect(await screen.findByRole("link", { name: "Revisar en GitHub" })).toHaveAttribute(
        "href",
        PULL,
      );
      expect(calls).toContainEqual({
        route: PROPOSE,
        body: { analysisId: ANALYSIS_ID, edits: [{ id: "web", name: "Tienda" }] },
      });
      await vi.waitFor(() =>
        expect(screen.queryByRole("region", { name: /sin proponer/ })).toBeNull(),
      );
    });

    it("oculta una pieza, y si falla conserva el cambio y lo explica", async () => {
      const calls = stubApi(answersWith(editing(), { [PROPOSE]: failure(409, "map_outdated") }));
      openNode("web");
      fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
      fireEvent.click(screen.getByRole("checkbox", { name: /Ocultar del mapa/ }));
      click("Guardar cambio");
      expect(await screen.findByText("Se oculta del mapa.")).toBeInTheDocument();
      click("Proponer cambio");
      expect(await screen.findByText(/cambiaron después de hacer este mapa/)).toBeInTheDocument();
      expect(calls.find((call) => call.route === PROPOSE)?.body).toMatchObject({
        edits: [{ id: "web", hide: true }],
      });
      click("Deshacer");
      expect(screen.queryByText("Se oculta del mapa.")).toBeNull();
    });

    it("con una propuesta abierta la sigue, cuenta cómo acabó y no deja hacer otra", async () => {
      const checks = [check("CI", "failed")];
      const answers = answersWith(editing([proposal("open", { checks })]), {
        [REFRESH]: undefined,
      });
      const calls = stubApi(answers);
      openNode("web");
      expect(await screen.findByText(/Propuesta pendiente.*1 cambio de Bea/)).toBeInTheDocument();
      expect(screen.getByText("Falló «CI» en GitHub.")).toBeInTheDocument();
      // Al abrir el proyecto se pregunta a GitHub.
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(REFRESH));
      fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
      expect(screen.getByText(/ya tiene una propuesta/)).toBeInTheDocument();
      answers[EDITING] = editing([proposal("merged")]);
      click("Actualizar la propuesta");
      expect(
        await screen.findByText(/La propuesta se aceptó.*En unos minutos/),
      ).toBeInTheDocument();
    });

    it("al abrir el mapa nuevo deja de decir que la propuesta se aceptó", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const answers = answersWith(editing([proposal("open")]), {
        [REFRESH]: undefined,
        [LAST]: { items: [{ id: ANA }] },
      });
      const calls = stubApi(answers);
      openNode("web");
      await screen.findByText(/Propuesta pendiente/);
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(LAST));
      answers[EDITING] = editing([proposal("merged")]);
      answers[LAST] = { items: [{ id: BEA }] };
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      expect(await screen.findByText(/La propuesta se aceptó/)).toBeInTheDocument();
      const openNew = await screen.findByRole("button", { name: "Ver el mapa nuevo" });
      // Ya está: no se dice que llegará en unos minutos.
      await vi.waitFor(() => expect(screen.queryByText(/En unos minutos/)).toBeNull());
      fireEvent.click(openNew);
      await vi.waitFor(() => expect(screen.queryByText(/La propuesta se aceptó/)).toBeNull());
    });

    it("una propuesta que ya había terminado no se enseña", async () => {
      stubApi(answersWith(editing([proposal("merged")])));
      openNode("web");
      await screen.findByRole("button", { name: /^Editar / });
      expect(screen.queryByText(/La propuesta se aceptó/)).toBeNull();
    });

    it("sin activar, un dueño ve dónde hacerlo y un editor a quién pedirlo", async () => {
      const answers = answersWith(editing([], []));
      stubApi(answers);
      openNode("web");
      fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
      expect(screen.getByRole("link", { name: "Activarlo en Repositorios" })).toHaveAttribute(
        "href",
        `/w/${WS}/repositorios`,
      );
      cleanup();
      answers["GET /auth/session"] = account("editor");
      openNode("web");
      fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
      expect(screen.getByText(/Pide a un dueño/)).toBeInTheDocument();
    });

    it.each<[string, Routes]>([
      ["quien solo mira", { "GET /auth/session": account("viewer") }],
      ["una API sin la app", { [EDITING]: { enabled: false, projects: [], items: [] } }],
      [
        "un proyecto sin repositorio",
        { [`GET /workspaces/${WS}/github/repositories`]: { enabled: true, items: [] } },
      ],
    ])("no se ofrece con %s", async (_name, extra) => {
      const calls = stubApi(answersWith(editing(), extra));
      openNode("web");
      await screen.findByText("Nivel 2 · Contenedores");
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(EDITING));
      expect(screen.queryByRole("button", { name: /^Editar / })).toBeNull();
    });
  });

  describe("añadir una pieza (ADR-062)", () => {
    const EDITING = `GET /workspaces/${WS}/proposals`;
    const PIECES = `GET /workspaces/${WS}/pieces`;
    const PROPOSE = `POST /workspaces/${WS}/projects/${PROJECT}/pieces`;
    const PREVIEW = `${PROPOSE}/preview`;
    const REFRESH = `${PROPOSE}/refresh`;
    const PULL = "https://github.com/nova/store/pull/14";
    const NEW = { template: "api-python", name: "zona-clientes", folder: "" };
    const piece = (state: string, extra = {}) => ({
      ...NEW,
      projectId: PROJECT,
      path: "zona-clientes",
      state,
      url: PULL,
      checks: [],
      author: "Bea",
      createdAt: DATE,
      checkedAt: DATE,
      ...extra,
    });
    const answersWith = (items: object[] = [], extra: Routes = {}) =>
      signedIn({
        ...GITHUB,
        [GRAPH]: example,
        [EDITING]: { enabled: true, projects: [PROJECT], items: [] },
        [PIECES]: { enabled: true, items },
        [PREVIEW]: { path: "zona-clientes", files: ["README.md", "app/main.py"] },
        [REFRESH]: undefined,
        ...extra,
      });
    const openMap = () => renderAt(`/w/${WS}/p/${PROJECT}?vista=nova`);

    it("elige, enseña los archivos y qué falta, y la propone", async () => {
      const answers = answersWith([], { [PROPOSE]: undefined });
      const calls = stubApi(answers);
      openMap();
      await openPieceForm();
      fireEvent.click(screen.getByRole("radio", { name: /^API en Python/ }));
      type("Nombre", " zona-clientes ");
      click("Ver qué se creará");
      expect(await screen.findByText("app/main.py")).toBeInTheDocument();
      expect(screen.getByText(/no se publica sola en internet/)).toBeInTheDocument();
      expect(calls.map((call) => call.route)).not.toContain(PROPOSE);
      answers[PIECES] = { enabled: true, items: [piece("open")] };
      click("Proponer pieza");
      expect(
        await screen.findByRole("link", { name: "Revisar la pieza en GitHub" }),
      ).toHaveAttribute("href", PULL);
      expect(calls).toContainEqual({ route: PREVIEW, body: NEW });
      expect(calls).toContainEqual({ route: PROPOSE, body: NEW });
      expect(screen.queryByRole("button", { name: "Añadir pieza" })).toBeNull();
    });

    it("se ofrece también en el informe", async () => {
      stubApi(answersWith());
      renderAt(`/w/${WS}/p/${PROJECT}?pantalla=informe`);
      await openPieceForm();
      expect(screen.getByRole("button", { name: "Informe", pressed: true })).toBeInTheDocument();
      expect(screen.getByLabelText("Nombre")).toBeInTheDocument();
    });

    it("si ya hay una API, dice por qué su plantilla sale primero", async () => {
      const { nodes, ...graph } = JSON.parse(example) as { nodes: object[] };
      const api = {
        id: "app:pagos",
        level: 2,
        kind: "backend",
        name: "pagos",
        parentId: "nova",
        tech: [{ name: "Python" }],
      };
      stubApi(answersWith([], { [GRAPH]: JSON.stringify({ ...graph, nodes: [...nodes, api] }) }));
      openMap();
      await openPieceForm();
      expect(screen.getAllByRole("radio")[0]).toBe(
        screen.getByRole("radio", { name: /^API en Python/ }),
      );
      expect(screen.getByText(/Sale primero la API en Python/)).toBeInTheDocument();
    });

    it("si no se puede, lo explica y conserva lo escrito", async () => {
      stubApi(answersWith([], { [PREVIEW]: failure(409, "js_workspace") }));
      openMap();
      await openPieceForm();
      type("Nombre", "panel");
      click("Ver qué se creará");
      expect(await screen.findByRole("alert")).toHaveTextContent(/agrupa sus piezas de JavaScript/);
      expect(screen.getByLabelText("Nombre")).toHaveValue("panel");
    });

    it("sigue la propuesta hasta que se acepta, y entonces deja añadir otra", async () => {
      const answers = answersWith([piece("open", { checks: [check("CI", "failed")] })]);
      const calls = stubApi(answers);
      openMap();
      expect(
        await screen.findByText(/Pieza pendiente de aceptar.*zona-clientes, de Bea/),
      ).toBeInTheDocument();
      expect(screen.getByText("Falló «CI» en GitHub.")).toBeInTheDocument();
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(REFRESH));
      answers[PIECES] = {
        enabled: true,
        items: [piece("merged", { checkedAt: "2999-01-01T00:00:00Z" })],
      };
      click("Actualizar la pieza");
      expect(await screen.findByText(/La pieza se aceptó/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Añadir pieza" })).toBeInTheDocument();
    });

    it("una aceptada antes de hacer este mapa ya no se cuenta", async () => {
      stubApi(answersWith([piece("merged", { checkedAt: "2000-01-01T00:00:00Z" })]));
      openMap();
      await screen.findByRole("button", { name: "Añadir pieza" });
      expect(screen.queryByText(/La pieza se aceptó/)).toBeNull();
    });

    it("sin activar, un dueño ve dónde hacerlo", async () => {
      stubApi(answersWith([], { [EDITING]: { enabled: true, projects: [], items: [] } }));
      openMap();
      await openPieceForm();
      expect(screen.getByRole("link", { name: "Activarlo en Repositorios" })).toBeInTheDocument();
    });

    it.each<[string, Routes]>([
      ["quien solo mira", { "GET /auth/session": account("viewer") }],
      ["una API que no las añade", { [PIECES]: { enabled: false, items: [] } }],
    ])("no se ofrece con %s", async (_name, extra) => {
      const calls = stubApi(answersWith([], extra));
      openMap();
      await screen.findByText("Nivel 2 · Contenedores");
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(PIECES));
      expect(screen.queryByRole("button", { name: "Añadir pieza" })).toBeNull();
    });
  });

  describe("salud en la lista de proyectos (ADR-064)", () => {
    const HEALTH = `GET /workspaces/${WS}/health`;
    const PROJECTS = {
      [`GET /workspaces/${WS}/projects`]: {
        items: [
          { id: PROJECT, name: "Alfa" },
          { id: ANA, name: "Beta" },
          { id: BEA, name: "Gamma" },
        ],
      },
    };

    it("pone lo urgente primero, dice qué pasa y lleva a las tareas", async () => {
      stubApi(
        signedIn({
          ...PROJECTS,
          [HEALTH]: {
            items: [
              projectHealth(PROJECT, "green"),
              projectHealth(ANA, "red"),
              projectHealth(BEA, null, { open: 2, review: 1 }, true),
            ],
          },
        }),
      );
      renderAt(`/w/${WS}`);
      expect(await screen.findByText("1 urgente")).toBeInTheDocument();
      const names = screen
        .getAllByRole("link", { name: /^(Alfa|Beta|Gamma)$/ })
        .map((link) => link.textContent);
      expect(names).toEqual(["Beta", "Gamma", "Alfa"]);
      const [, beta, gamma, alfa] = screen.getAllByRole("row");
      expect(beta).toHaveTextContent("1 urgente");
      expect(gamma).toHaveTextContent("Sin mapa");
      expect(alfa).toHaveTextContent("Sin avisos");
      expect(
        screen.getByRole("link", { name: "2 tareas sin cerrar (1 por comprobar)" }),
      ).toHaveAttribute("href", `/w/${WS}/p/${BEA}?pantalla=tareas`);
      // Solo un detalle abierto a la vez, con el texto completo.
      await openDetail("Gamma");
      expect(screen.getByText("Hay reglas nuevas: analízalo de nuevo")).toBeInTheDocument();
      await openDetail("Beta");
      expect(screen.getByText("2 problemas, 1 urgente")).toBeInTheDocument();
      expect(screen.queryByText("Hay reglas nuevas: analízalo de nuevo")).toBeNull();
    });

    it("si no se sabe cómo va un proyecto, no dice que le falte el mapa", async () => {
      stubApi(signedIn({ ...PROJECTS, [HEALTH]: failure(500) }));
      renderAt(`/w/${WS}`);
      await screen.findByRole("link", { name: "Alfa" });
      expect(screen.queryByText(/^Sin mapa/)).toBeNull();
      expect(screen.queryByText("Sin repositorio")).toBeNull();
    });

    it("un proyecto sin permiso en GitHub va antes: su mapa no se puede actualizar", async () => {
      const connection = {
        id: ANA,
        githubId: 5,
        fullName: "nova/gamma",
        access: "removed",
        project: { id: BEA, name: "Gamma" },
        connectedAt: DATE,
      };
      stubApi(
        signedIn({
          ...PROJECTS,
          ...GITHUB,
          [`GET /workspaces/${WS}/github/repositories`]: {
            enabled: true,
            canConnect: true,
            canEdit: true,
            items: [connection],
          },
          [HEALTH]: { items: [projectHealth(PROJECT, "amber")] },
        }),
      );
      renderAt(`/w/${WS}`);
      await vi.waitFor(() =>
        expect(
          screen
            .getAllByRole("link", { name: /^(Alfa|Beta|Gamma)$/ })
            .map((link) => link.textContent),
        ).toEqual(["Gamma", "Alfa", "Beta"]),
      );
      // El aviso se ve sin abrir el detalle.
      expect(screen.getByText("Sin permiso")).toBeInTheDocument();
    });

    it("al terminar un análisis pide el informe nuevo, sin recargar", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const answers = signedIn({
        ...PROJECTS,
        [JOBS]: jobs(job("running")),
        [HEALTH]: { items: [projectHealth(PROJECT, null)] },
      });
      const calls = stubApi(answers);
      renderAt(`/w/${WS}`);
      await vi.waitFor(() => expect(calls.some((call) => call.route === HEALTH)).toBe(true));
      answers[JOBS] = jobs(job("done"));
      answers[HEALTH] = { items: [projectHealth(PROJECT, "green")] };
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await screen.findByText("Sin avisos")).toBeInTheDocument();
    });

    it("si no se sabe, la lista sale igual, por nombre", async () => {
      stubApi(signedIn({ ...PROJECTS, [HEALTH]: failure(500) }));
      renderAt(`/w/${WS}`);
      expect(await screen.findByRole("link", { name: "Alfa" })).toBeInTheDocument();
      expect(screen.queryByText(/problemas/)).toBeNull();
    });
  });

  describe("tareas (ADR-064)", () => {
    const TASKS = `GET /workspaces/${WS}/projects/${PROJECT}/tasks`;
    const CREATE = `POST /workspaces/${WS}/projects/${PROJECT}/tasks`;
    const CHANGE = `PATCH /workspaces/${WS}/projects/${PROJECT}/tasks/${ANA}`;
    const REMOVE = `DELETE /workspaces/${WS}/projects/${PROJECT}/tasks/${ANA}`;
    const RULE = "security/env-file";
    const TITLE = "El formulario no llega";
    const graph = JSON.stringify({
      ...(JSON.parse(example) as object),
      findings: [warning(RULE, "Archivo .env")],
    });
    const task = (extra = {}) => ({
      id: ANA,
      kind: "request",
      title: TITLE,
      detail: "Desde ayer",
      priority: "high",
      state: "pending",
      pieces: [{ id: "web", name: "nova-web" }],
      ruleId: null,
      assignee: { userId: BEA, name: "Bea" },
      author: "Ana",
      createdAt: DATE,
      updatedAt: DATE,
      ...extra,
    });
    const answersWith = (items: object[], extra: Routes = {}) =>
      signedIn({ ...GITHUB, [GRAPH]: graph, [TASKS]: { items }, ...extra });
    const open = (search = "?pantalla=tareas") => renderAt(`/w/${WS}/p/${PROJECT}${search}`);
    const item = async () => within(await screen.findByRole("article", { name: TITLE }));

    it("apunta un pedido con su pieza, su prioridad y su responsable", async () => {
      const answers = answersWith([], { [CREATE]: task() });
      const calls = stubApi(answers);
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Nueva tarea" }));
      type("Qué hay que hacer", ` ${TITLE} `);
      fireEvent.change(screen.getByLabelText(/^Mensaje del cliente/), {
        target: { value: "Desde ayer\n" },
      });
      type("Prioridad", "high");
      type("Quién se encarga", BEA);
      type("Piezas afectadas", "web");
      expect(screen.getByRole("button", { name: /^Quitar / })).toBeInTheDocument();
      answers[TASKS] = { items: [task()] };
      click("Crear tarea");
      expect(await screen.findByText("Sin cerrar (1)")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Tareas (1)" })).toBeInTheDocument();
      expect(calls.find((call) => call.route === CREATE)?.body).toMatchObject({
        kind: "request",
        title: TITLE,
        detail: "Desde ayer",
        priority: "high",
        assigneeId: BEA,
        ruleId: null,
        pieces: [{ id: "web" }],
      });
    });

    it("si la API la rechaza, lo explica y conserva lo escrito", async () => {
      stubApi(answersWith([], { [CREATE]: failure(422, "contains_secret") }));
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Nueva tarea" }));
      type("Qué hay que hacer", TITLE);
      click("Crear tarea");
      expect(await screen.findByRole("alert")).toHaveTextContent(/parece llevar una clave/);
      expect(screen.getByLabelText("Qué hay que hacer")).toHaveValue(TITLE);
    });

    it("cambia el estado, edita y borra", async () => {
      const answers = answersWith([task()], { [CHANGE]: task(), [REMOVE]: undefined });
      const calls = stubApi(answers);
      open();
      answers[TASKS] = { items: [task({ state: "doing" })] };
      fireEvent.change((await item()).getByRole("combobox"), { target: { value: "doing" } });
      expect(await screen.findByDisplayValue("En curso")).toBeInTheDocument();
      expect(calls).toContainEqual({ route: CHANGE, body: { state: "doing" } });
      await vi.waitFor(() => expect(screen.getByRole("combobox")).toBeEnabled());
      click(`Editar ${TITLE}`);
      type("Prioridad", "low");
      click("Guardar");
      await vi.waitFor(() =>
        expect(screen.queryByRole("heading", { name: "Cambiar la tarea" })).toBeNull(),
      );
      expect(calls.findLast((call) => call.route === CHANGE)?.body).toMatchObject({
        title: TITLE,
        priority: "low",
        assigneeId: BEA,
      });
      answers[TASKS] = { items: [] };
      click(`Borrar ${TITLE}`);
      click(`Sí, borrar ${TITLE}`);
      expect(await screen.findByText(/No hay nada pendiente/)).toBeInTheDocument();
    });

    it("un problema del informe se convierte en tarea con un clic", async () => {
      const made = task({ kind: "problem", ruleId: RULE });
      const answers = answersWith([], { [CREATE]: made });
      const calls = stubApi(answers);
      open("?pantalla=informe");
      const button = await screen.findByRole("button", { name: /^Crear tarea: / });
      answers[TASKS] = { items: [made] };
      fireEvent.click(button);
      expect(await screen.findByText("Tiene una tarea: pendiente.")).toBeInTheDocument();
      expect(calls.find((call) => call.route === CREATE)?.body).toMatchObject({
        kind: "problem",
        ruleId: RULE,
        pieces: [{ id: "redis" }],
      });
      click("Ver las tareas");
      expect((await item()).queryByText(/ya no sale en el informe/)).toBeNull();
    });

    it("avisa si el problema ya no sale, y no la cierra sola", async () => {
      stubApi(answersWith([task({ kind: "problem", ruleId: "deployment/docker-root" })]));
      open();
      expect((await item()).getByText(/ya no sale en el informe/)).toBeInTheDocument();
      expect(screen.getByDisplayValue("Pendiente")).toBeInTheDocument();
    });

    it("se escribe desde una pieza del mapa, que cuenta sus tareas", async () => {
      stubApi(answersWith([task()]));
      open("?vista=nova&nodo=redis");
      const web = await screen.findByTestId("node-web");
      expect(within(web).getByTitle("1 tarea sin cerrar")).toBeInTheDocument();
      fireEvent.click(await screen.findByRole("button", { name: "Nueva tarea aquí" }));
      expect(await screen.findByRole("heading", { name: "Nueva tarea" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Quitar / })).toBeInTheDocument();
      type("Qué hay que hacer", "A medias");
      click("Mapa");
      fireEvent.click(
        await screen.findByRole("button", { name: "Añadir a la tarea que escribes" }),
      );
      expect(await screen.findByLabelText("Qué hay que hacer")).toHaveValue("A medias");
    });

    it("lleva a la pieza en el mapa, y dice cuál ya no está", async () => {
      const pieces = [
        { id: "web", name: "nova-web" },
        { id: "vieja", name: "Vieja" },
      ];
      stubApi(answersWith([task({ pieces })]));
      open();
      const row = await item();
      expect(row.getByText("Vieja (ya no está en el mapa)")).toBeInTheDocument();
      fireEvent.click(row.getByRole("button", { name: /^Ver en el mapa: / }));
      expect(await screen.findByTestId("node-web")).toBeInTheDocument();
      expect(location.search).toBe("?vista=nova&nodo=web");
    });

    it("quien solo mira las ve, sin poder cambiarlas", async () => {
      stubApi(answersWith([task()], { "GET /auth/session": account("viewer") }));
      open();
      const row = await item();
      expect(row.getByText("Pendiente")).toBeInTheDocument();
      expect(row.queryByRole("combobox")).toBeNull();
      expect(row.queryByRole("button", { name: /^(Editar|Borrar)/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Nueva tarea" })).toBeNull();
    });

    const solve = async () => {
      const row = await item();
      fireEvent.click(await row.findByText("Cómo resolverla"));
      return row;
    };

    describe("de la tarea al cambio en GitHub", () => {
      const LINK = `PUT /workspaces/${WS}/projects/${PROJECT}/tasks/${ANA}/pull`;
      const UNLINK = `DELETE /workspaces/${WS}/projects/${PROJECT}/tasks/${ANA}/pull`;
      const REFRESH_TASKS = `POST /workspaces/${WS}/projects/${PROJECT}/tasks/refresh`;
      const PROPOSE_MAP = `POST /workspaces/${WS}/projects/${PROJECT}/proposals`;
      const EDITABLE: Routes = {
        [`GET /workspaces/${WS}/proposals`]: { enabled: true, projects: [PROJECT], items: [] },
        [REFRESH_TASKS]: undefined,
      };
      it("un cambio del mapa hecho desde la tarea se enlaza con ella", async () => {
        const answers = answersWith([task()], { ...EDITABLE, [PROPOSE_MAP]: undefined });
        const calls = stubApi(answers);
        open();
        const row = await solve();
        fireEvent.click(
          await row.findByRole("button", { name: "Corregir el mapa o añadir una pieza" }),
        );
        expect(await screen.findByText(/^Cambio para la tarea/)).toBeInTheDocument();
        expect(location.search).toBe("?vista=nova&nodo=web");
        fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
        type("Nombre", "Tienda nueva");
        click("Guardar cambio");
        answers[TASKS] = { items: [task({ state: "doing", pull: taskPull() })] };
        click("Proponer cambio");
        await vi.waitFor(() => expect(screen.queryByText(/^Cambio para la tarea/)).toBeNull());
        expect(calls.find((call) => call.route === PROPOSE_MAP)?.body).toMatchObject({
          taskId: ANA,
        });
        click("Tareas (1)");
        const updated = await item();
        expect(updated.getByText(/Cambio nº 12: pendiente de aceptar/)).toBeInTheDocument();
        expect(updated.getByRole("link", { name: "Revisar en GitHub" })).toHaveAttribute(
          "href",
          taskPull().url,
        );
        // Con un cambio abierto no se ofrece otro.
        expect(
          updated.queryByRole("button", { name: "Corregir el mapa o añadir una pieza" }),
        ).toBeNull();
      });

      it("si se deja, el cambio ya no es de la tarea", async () => {
        const calls = stubApi(answersWith([task()], { ...EDITABLE, [PROPOSE_MAP]: undefined }));
        open();
        const row = await solve();
        fireEvent.click(
          await row.findByRole("button", { name: "Corregir el mapa o añadir una pieza" }),
        );
        fireEvent.click(await screen.findByRole("button", { name: "Dejarlo" }));
        fireEvent.click(await screen.findByRole("button", { name: /^Editar / }));
        type("Nombre", "Tienda nueva");
        click("Guardar cambio");
        click("Proponer cambio");
        await vi.waitFor(() => expect(calls.some((c) => c.route === PROPOSE_MAP)).toBe(true));
        expect(calls.find((call) => call.route === PROPOSE_MAP)?.body).not.toHaveProperty("taskId");
      });

      it("enlaza un cambio ajeno por su número, y explica si no existe", async () => {
        const answers = answersWith([task()], {
          ...EDITABLE,
          [LINK]: failure(422, "pull_not_found"),
        });
        const calls = stubApi(answers);
        open();
        const row = await solve();
        fireEvent.change(await row.findByLabelText(/Escribe su número/), {
          target: { value: "12" },
        });
        fireEvent.click(row.getByRole("button", { name: "Enlazar" }));
        expect(await row.findByRole("alert")).toHaveTextContent(/no es de ninguna propuesta/);
        const linked = task({ state: "review", pull: taskPull("merged") });
        answers[LINK] = linked;
        answers[TASKS] = { items: [linked] };
        fireEvent.click(row.getByRole("button", { name: "Enlazar" }));
        expect(await screen.findByText(/Cambio nº 12: aceptado/)).toBeInTheDocument();
        await vi.waitFor(() => expect(row.getByLabelText(/Escribe su número/)).toHaveValue(""));
        expect(screen.getByText(/Si lo quitas, la tarea vuelve a «Pendiente»/)).toBeInTheDocument();
        expect(calls.findLast((call) => call.route === LINK)?.body).toEqual({ number: 12 });
        answers[UNLINK] = task();
        answers[TASKS] = { items: [task()] };
        click(`Quitar el cambio de ${TITLE}`);
        await vi.waitFor(() => expect(screen.queryByText(/Cambio nº 12/)).toBeNull());
      });

      it("al abrir el proyecto mira en GitHub los cambios abiertos", async () => {
        const answers = answersWith([task({ state: "doing", pull: taskPull() })], EDITABLE);
        const calls = stubApi(answers);
        open();
        await item();
        answers[TASKS] = { items: [task({ state: "review", pull: taskPull("merged") })] };
        await vi.waitFor(() => expect(calls.some((c) => c.route === REFRESH_TASKS)).toBe(true));
        expect(screen.getByRole("article", { name: TITLE })).toBeInTheDocument();
      });

      it("sin permiso para proponer lo dice, y el encargo se puede copiar igual", async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        stubApi(
          answersWith([task()], {
            [`GET /workspaces/${WS}/proposals`]: { enabled: true, projects: [], items: [] },
          }),
        );
        open();
        const row = await solve();
        expect(await row.findByText(/hace falta un permiso aparte/)).toBeInTheDocument();
        expect(
          row.queryByRole("button", { name: "Corregir el mapa o añadir una pieza" }),
        ).toBeNull();
        fireEvent.click(row.getByRole("button", { name: /^Copiar el encargo/ }));
        expect(await row.findByText(/^Copiado/)).toBeInTheDocument();
        expect(writeText.mock.calls[0]?.[0]).toContain("> Desde ayer");
      });
    });
  });

  describe("arreglar problemas del informe (ADR-061)", () => {
    const EDITING = `GET /workspaces/${WS}/proposals`;
    const FIXES = `GET /workspaces/${WS}/fixes`;
    const START = `POST /workspaces/${WS}/projects/${PROJECT}/fixes`;
    const REFRESH = `${START}/refresh`;
    const PULL = "https://github.com/nova/store/pull/13";
    const RULE = "security/tls-verification-disabled";
    const PROPOSE = /^Proponer arreglo: Una conexión segura/;
    const graph = JSON.stringify({
      ...(JSON.parse(example) as object),
      findings: [warning(RULE, "Sin comprobar"), warning("security/env-file", "Archivo .env")],
    });
    const fix = (state: string, extra = {}) => ({
      projectId: PROJECT,
      ruleId: RULE,
      state,
      error: null,
      url: state === "preparing" || state === "failed" ? null : PULL,
      fixed: state === "open" ? [{ path: "src/client.ts", lines: [7] }] : [],
      pending: [],
      checks: [],
      author: "Bea",
      createdAt: DATE,
      checkedAt: DATE,
      ...extra,
    });
    const answersWith = (value: object, extra: Routes = {}) =>
      signedIn({
        ...GITHUB,
        [GRAPH]: graph,
        [EDITING]: { enabled: true, projects: [PROJECT], items: [] },
        [FIXES]: value,
        [REFRESH]: undefined,
        ...extra,
      });
    const openReport = () => renderAt(`/w/${WS}/p/${PROJECT}?pantalla=informe`);

    it("enseña qué cambia y qué probar, lo pide y lo sigue hasta que se acepta", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const answers = answersWith(fixes(), { [START]: undefined });
      const calls = stubApi(answers);
      openReport();
      fireEvent.click(await screen.findByRole("button", { name: PROPOSE }));
      const confirm = within(screen.getByRole("region", { name: "Confirmar el arreglo" }));
      expect(screen.getByText(/se puede proponer el arreglo sin saber/)).toBeInTheDocument();
      expect(confirm.getByText("src/client.ts")).toBeInTheDocument();
      expect(confirm.getByText(/Prueba lo que usa esa conexión/)).toBeInTheDocument();
      expect(calls.map((call) => call.route)).not.toContain(START);
      answers[FIXES] = fixes(fix("preparing"));
      click("Sí, proponerlo");
      expect(await screen.findByText(/Preparando el arreglo/)).toBeInTheDocument();
      expect(calls).toContainEqual({
        route: START,
        body: { analysisId: ANALYSIS_ID, ruleId: RULE },
      });
      expect(screen.queryByRole("button", { name: PROPOSE })).toBeNull();
      const pending = [{ path: "src/otro.ts", lines: [3, 9] }];
      answers[FIXES] = fixes(fix("open", { pending, checks: [check("CI", "failed")] }));
      await vi.advanceTimersByTimeAsync(3000);
      expect(await screen.findByRole("link", { name: "Revisar en GitHub" })).toHaveAttribute(
        "href",
        PULL,
      );
      expect(screen.getByText("Falló «CI» en GitHub.")).toBeInTheDocument();
      expect(screen.getByText("src/otro.ts:3, 9")).toBeInTheDocument();
      answers[FIXES] = fixes(fix("merged"));
      click("Actualizar el arreglo");
      expect(await screen.findByText(/El arreglo se aceptó/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Proponer/ })).toBeNull();
      expect(calls.map((call) => call.route)).toContain(REFRESH);
    });

    it("si el problema sigue en un mapa posterior al arreglo, se puede proponer de nuevo", async () => {
      stubApi(answersWith(fixes(fix("merged", { checkedAt: "2026-01-01T00:00:00.000Z" }))));
      openReport();
      expect(await screen.findByRole("button", { name: PROPOSE })).toBeInTheDocument();
      expect(screen.queryByText(/El arreglo se aceptó/)).toBeNull();
    });

    it("si no se puede empezar, lo explica", async () => {
      stubApi(answersWith(fixes(), { [START]: failure(409, "map_outdated") }));
      openReport();
      fireEvent.click(await screen.findByRole("button", { name: PROPOSE }));
      click("Sí, proponerlo");
      expect(await screen.findByText(/El código cambió después/)).toBeInTheDocument();
    });

    it("un fallo al prepararlo se explica y deja probar otra vez", async () => {
      stubApi(answersWith(fixes(fix("failed", { error: "timeout" }))));
      openReport();
      expect(
        await screen.findByText(/No se pudo preparar el arreglo a tiempo/),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Proponer otra vez/ })).toBeInTheDocument();
    });

    it("solo se ofrece en los problemas que se pueden arreglar; los demás se copian", async () => {
      stubApi(answersWith(fixes()));
      openReport();
      await screen.findByRole("button", { name: PROPOSE });
      const options = { hidden: true };
      expect(screen.getAllByRole("button", { name: /^Proponer/, ...options })).toHaveLength(1);
      expect(
        screen.getAllByRole("button", { name: /^Copiar para quien programa/, ...options }),
      ).toHaveLength(2);
    });

    it("sin activar, un dueño ve dónde hacerlo", async () => {
      stubApi(answersWith(fixes(), { [EDITING]: { enabled: true, projects: [], items: [] } }));
      openReport();
      fireEvent.click(await screen.findByRole("button", { name: PROPOSE }));
      expect(screen.getByRole("link", { name: "Activarlo en Repositorios" })).toBeInTheDocument();
    });

    it("quien solo mira ve cómo va, sin botones ni preguntar a GitHub", async () => {
      const calls = stubApi(
        answersWith(fixes(fix("open")), { "GET /auth/session": account("viewer") }),
      );
      openReport();
      expect(await screen.findByText(/pendiente de aceptar/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Proponer|^Actualizar el arreglo/ })).toBeNull();
      expect(calls.map((call) => call.route)).not.toContain(REFRESH);
    });

    it("si la API no arregla avisos, no se ofrece", async () => {
      const calls = stubApi(answersWith({ enabled: false, items: [] }));
      openReport();
      await screen.findByRole("region", { name: "Qué arreglar" });
      await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(FIXES));
      expect(screen.queryByRole("button", { name: PROPOSE })).toBeNull();
    });
  });

  describe("historial de un proyecto (ADR-066)", () => {
    const SAVED = `GET /workspaces/${WS}/projects/${PROJECT}/analyses?limit=200`;
    const OLD_GRAPH = `GET /workspaces/${WS}/projects/${PROJECT}/analyses/${BEA}/graph`;
    const path = `/w/${WS}/p/${PROJECT}`;
    const NONE = {
      nodesAdded: 0,
      nodesRemoved: 0,
      nodesChanged: 0,
      edgesAdded: 0,
      edgesRemoved: 0,
      problemsAdded: 0,
      problemsRemoved: 0,
    };
    const saved = (id: string, more = {}) => ({
      id,
      createdAt: DATE,
      commitSha: "a".repeat(40),
      analyzerVersion: "0.0.0+a",
      report: { light: "green", problemCount: 0, urgentCount: 0 },
      changes: NONE,
      ...more,
    });
    const ITEMS = [
      saved(ANALYSIS_ID, { changes: { ...NONE, nodesAdded: 1 }, analyzerVersion: "0.0.0+b" }),
      saved(ANA),
      saved(BEA, { changes: null, report: null }),
    ];

    it("dice qué cambió en cada mapa y esconde los que no cambiaron nada", async () => {
      stubApi(signedIn({ [SAVED]: { items: ITEMS } }));
      renderAt(`${path}?pantalla=cambios`);
      await screen.findByRole("list", { name: "Mapas guardados" });
      const [first, last, ...rest] = rows();
      expect(rest).toEqual([]);
      expect(first).toHaveTextContent("1 pieza nueva");
      expect(first).toHaveTextContent("Abierto");
      expect(first).toHaveTextContent("mejoró su forma de analizar");
      expect(last).toHaveTextContent("El primero que se guarda");
      click("Ver también los mapas sin cambios (1)");
      expect(rows()).toHaveLength(3);
    });

    it("abre un mapa anterior solo para mirar, y vuelve al último", async () => {
      const FIX = `GET /workspaces/${WS}/projects/${PROJECT}/fixes`;
      const calls = stubApi(
        signedIn({ [SAVED]: { items: ITEMS }, [OLD_GRAPH]: example, [FIX]: fixes() }),
      );
      renderAt(`${path}?pantalla=cambios`);
      await screen.findByRole("list", { name: "Mapas guardados" });
      fireEvent.click(within(rows()[1]!).getByRole("button"));
      expect(
        await screen.findByText(/un mapa anterior, del .+, solo para mirar/),
      ).toBeInTheDocument();
      await screen.findByRole("button", { name: "Informe" });
      expect(calls.map((call) => call.route)).toContain(OLD_GRAPH);
      expect(location.search).toBe(`?version=${BEA}&pantalla=informe`);
      expect(screen.queryByRole("button", { name: /^Tareas/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Resumen" })).toBeNull();
      click("Volver al último mapa");
      await screen.findByRole("list", { name: "Mapas guardados" });
      expect(location.search).toBe("?pantalla=cambios");
      expect(screen.queryByText(/un mapa anterior/)).toBeNull();
    });

    describe("comparar dos mapas", () => {
      const LAST_GRAPH = `GET /workspaces/${WS}/projects/${PROJECT}/analyses/${ANALYSIS_ID}/graph`;
      const REPOSITORIES = `GET /workspaces/${WS}/github/repositories`;
      const base = JSON.parse(example) as Graph;
      const before: Graph = {
        ...base,
        nodes: base.nodes.map((node) => (node.id === "redis" ? { ...node, name: "Caché" } : node)),
        findings: [...base.findings, warning("security/cookie-without-secure", "x") as Finding],
      };
      const routes = () =>
        signedIn({
          [SAVED]: { items: [ITEMS[0], saved(BEA, { commitSha: "b".repeat(40) })] },
          [LAST_GRAPH]: example,
          [OLD_GRAPH]: JSON.stringify(before),
          [REPOSITORIES]: {
            enabled: true,
            items: [
              {
                id: ANA,
                githubId: 1,
                fullName: "nova/store",
                access: "ok",
                project: { id: PROJECT, name: "Nova Store" },
                connectedAt: DATE,
              },
            ],
          },
        });

      it("con el anterior: dice qué cambió, avisa de lo dudoso y enlaza al código", async () => {
        stubApi(routes());
        renderAt(`${path}?pantalla=cambios`);
        await screen.findByRole("list", { name: "Mapas guardados" });
        click(/^Ver qué cambió/);
        const pieces = await screen.findByRole("region", { name: "Piezas que cambiaron" });
        expect(pieces).toHaveTextContent("Antes se llamaba Caché");
        expect(screen.getByText(/1 pieza cambió de nombre/)).toBeInTheDocument();
        expect(screen.getByRole("region", { name: "Avisos que ya no aparecen" })).toHaveTextContent(
          "src/client.ts",
        );
        expect(screen.getByRole("list", { name: "Ten en cuenta" })).toHaveTextContent(
          "Alguno de estos mapas es antiguo",
        );
        expect(
          await screen.findByRole("link", { name: "Ver el cambio en GitHub" }),
        ).toHaveAttribute(
          "href",
          `https://github.com/nova/store/compare/${"b".repeat(40)}...${"a".repeat(40)}`,
        );
        expect(location.search).toBe(`?pantalla=cambios&desde=${BEA}&hasta=${ANALYSIS_ID}`);
        fireEvent.click(within(pieces).getByRole("button", { name: /^Ver en el mapa/ }));
        expect(await screen.findByRole("button", { name: "Mapa", pressed: true })).toBeVisible();
        expect(location.search).toContain("nodo=redis");
      });

      it("se abre desde un enlace y se cierra", async () => {
        stubApi(routes());
        renderAt(`${path}?pantalla=cambios&desde=${BEA}&hasta=${ANALYSIS_ID}`);
        await screen.findByRole("region", { name: "Piezas que cambiaron" });
        expect(location.search).toContain(`desde=${BEA}`);
        click("Cerrar la comparación");
        expect(screen.queryByRole("region", { name: "Piezas que cambiaron" })).toBeNull();
        expect(location.search).toBe("?pantalla=cambios");
      });

      it("si uno de los dos ya no está, lo explica", async () => {
        const answers = routes();
        delete answers[OLD_GRAPH];
        stubApi(answers);
        renderAt(`${path}?pantalla=cambios&desde=${BEA}&hasta=${ANALYSIS_ID}`);
        expect(await screen.findByRole("alert")).toHaveTextContent("ya no está guardado");
      });
    });

    it("si ese mapa ya no está, lo explica", async () => {
      stubApi(signedIn());
      renderAt(`${path}?version=${BEA}`);
      expect(await screen.findByText(/ese mapa ya no está guardado/)).toBeInTheDocument();
    });
  });

  it("un workspace vacío invita a conectar un repositorio", async () => {
    const empty = { [`GET /workspaces/${WS}/projects`]: { items: [] } };
    stubApi(signedIn({ ...GITHUB, ...empty, [JOBS]: jobs() }));
    renderAt(`/w/${WS}`);
    expect(await screen.findByRole("link", { name: "Conectar un repositorio" })).toHaveAttribute(
      "href",
      `/w/${WS}/repositorios`,
    );
  });
});

describe("borrar la cuenta y el workspace", () => {
  it("la cuenta pide escribir el correo y explica qué hacer si es el único dueño", async () => {
    const routes = signedIn({ "DELETE /auth/account": failure(409, "last_owner") });
    const calls = stubApi(routes);
    renderAt("/cuenta");
    fireEvent.click(await screen.findByRole("button", { name: "Borrar mi cuenta" }));
    click("Borrar para siempre");
    expect(calls.some((call) => call.route.startsWith("DELETE"))).toBe(false);
    fireEvent.change(screen.getByLabelText("Escribe tu correo para confirmar"), {
      target: { value: "ana@example.com" },
    });
    click("Borrar para siempre");
    expect(await screen.findByText(/haz dueño a otra persona o bórralo antes/)).toBeInTheDocument();
    routes["DELETE /auth/account"] = undefined;
    routes["GET /auth/session"] = failure(401);
    click("Borrar para siempre");
    await vi.waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Mi cuenta" })).not.toBeInTheDocument(),
    );
  });

  it("el workspace pide su nombre y, si hace falta, la llave; después vuelve a la lista", async () => {
    const remove = `DELETE /workspaces/${WS}`;
    const routes = signedIn({
      [remove]: failure(403, "recent_login_required"),
      "POST /auth/login/options": { challenge: "x" },
      "POST /auth/login": undefined,
    });
    stubApi(routes);
    renderAt(`/w/${WS}/equipo`);
    fireEvent.click(await screen.findByRole("button", { name: "Borrar el cliente Equipo" }));
    fireEvent.change(screen.getByLabelText("Escribe el nombre del cliente para confirmar"), {
      target: { value: "Equipo" },
    });
    click("Borrar para siempre");
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await screen.findByText("Listo. Repite lo que querías hacer.");
    routes[remove] = undefined;
    routes["GET /auth/session"] = { ...account(), workspaces: [] };
    click("Borrar para siempre");
    expect(await screen.findByText(/Todavía no tienes clientes/)).toBeInTheDocument();
  });
});

describe("equipo", () => {
  it("quien no es dueño no lo ve", async () => {
    stubApi(signedIn({ "GET /auth/session": account("editor") }));
    renderAt(`/w/${WS}`);
    await screen.findByRole("link", { name: "Nova Store" });
    expect(screen.queryByRole("link", { name: /Equipo/ })).toBeNull();
  });

  it("cambia un rol y quita a un miembro", async () => {
    const bea = `/workspaces/${WS}/members/${BEA}`;
    const calls = stubApi(signedIn({ [`PATCH ${bea}`]: undefined, [`DELETE ${bea}`]: undefined }));
    renderAt(`/w/${WS}/equipo`);
    fireEvent.change(await screen.findByLabelText("Rol de bea@example.com"), {
      target: { value: "editor" },
    });
    await vi.waitFor(() =>
      expect(calls).toContainEqual({ route: `PATCH ${bea}`, body: { role: "editor" } }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Quitar bea@example.com" }));
    click("Sí, quitar bea@example.com");
    await vi.waitFor(() => expect(calls.map((call) => call.route)).toContain(`DELETE ${bea}`));
  });

  it("el único dueño no puede dejar de serlo", async () => {
    const ana = `PATCH /workspaces/${WS}/members/${ANA}`;
    stubApi(signedIn({ [ana]: failure(409, "last_owner") }));
    renderAt(`/w/${WS}/equipo`);
    fireEvent.change(await screen.findByLabelText("Rol de ana@example.com"), {
      target: { value: "viewer" },
    });
    expect(await screen.findByText("Tiene que quedar al menos un dueño.")).toBeInTheDocument();
  });

  it("invita y enseña el enlace una vez", async () => {
    const url = `${location.origin}/invitacion#${SECRET}`;
    const calls = stubApi(signedIn({ [`POST /workspaces/${WS}/invitations`]: { url } }));
    renderAt(`/w/${WS}/equipo`);
    const panel = within(await screen.findByRole("region", { name: "Invitaciones" }));
    fireEvent.change(panel.getByLabelText("Correo"), { target: { value: "eva@example.com" } });
    fireEvent.click(panel.getByRole("button", { name: "Crear invitación" }));
    expect(await panel.findByLabelText("Enlace de invitación")).toHaveTextContent(url);
    expect(calls).toContainEqual({
      route: `POST /workspaces/${WS}/invitations`,
      body: { email: "eva@example.com", role: "viewer" },
    });
  });

  it("crea un token y lo enseña una vez", async () => {
    const calls = stubApi(signedIn({ [`POST /workspaces/${WS}/tokens`]: { token: TOKEN } }));
    renderAt(`/w/${WS}/equipo`);
    const panel = within(await screen.findByRole("region", { name: "Tokens para la CLI" }));
    fireEvent.change(panel.getByLabelText("Nombre"), { target: { value: "ci" } });
    fireEvent.click(panel.getByRole("button", { name: "Crear token" }));
    expect(await panel.findByLabelText("Token")).toHaveTextContent(TOKEN);
    expect(calls).toContainEqual({
      route: `POST /workspaces/${WS}/tokens`,
      body: { name: "ci", scopes: ["read", "write"], days: 90 },
    });
  });
});
