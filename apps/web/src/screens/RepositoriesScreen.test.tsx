import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { leaveTo } from "../navigation/external.ts";
import { createAppRouter } from "../router.tsx";
import { failure, stubApi, type Routes } from "../test-api.ts";

vi.mock(import("../navigation/external.ts"), () => ({ leaveTo: vi.fn<typeof leaveTo>() }));

const WS = "11111111-2222-4333-8444-555555555555";
const ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const PROJECT = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "web" };
const EMPTY = { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Tienda" };
const DATE = "2027-01-02T12:00:00.000Z";
const API = `/workspaces/${WS}/github`;
const AUTHORIZE = "https://github.com/login/oauth/authorize?client_id=x";

const CONNECTION = {
  id: ID,
  githubId: 1,
  fullName: "nova/web",
  access: "ok",
  project: PROJECT,
  connectedAt: DATE,
};

function offer(githubId: number, fullName: string, connected = false) {
  return { githubId, fullName, private: true, connected };
}

function routes(extra: Routes = {}, role = "owner"): Routes {
  return {
    "GET /auth/session": {
      user: { id: ID, email: "ana@example.com", name: "Ana" },
      workspaces: [{ id: WS, name: "Equipo", role }],
    },
    [`GET /workspaces/${WS}/projects`]: { items: [PROJECT, EMPTY] },
    [`GET ${API}/repositories`]: { enabled: true, items: [] },
    [`GET ${API}/available`]: { items: [] },
    [`POST ${API}/connect`]: { url: AUTHORIZE },
    ...extra,
  };
}

function open(path = "/repositorios") {
  const router = createAppRouter(
    { api: createApiClient() },
    createMemoryHistory({ initialEntries: [`/w/${WS}${path}`] }),
  );
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  vi.mocked(leaveTo).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ir a GitHub", () => {
  it.each([
    ["Elegir repositorios en GitHub", true],
    ["Ya los elegí: ver la lista", false],
  ])("«%s» lleva a la dirección que da la API", async (name, install) => {
    const calls = stubApi(routes());
    open();
    fireEvent.click(await screen.findByRole("button", { name }));
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith(AUTHORIZE));
    expect(calls).toContainEqual({ route: `POST ${API}/connect`, body: { install } });
  });

  it.each(["https://github.com.mala.example/x", "javascript:alert(1)", "/w"])(
    "no sale a %s",
    async (url) => {
      stubApi(routes({ [`POST ${API}/connect`]: { url } }));
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Elegir repositorios en GitHub" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("algo inesperado");
      expect(leaveTo).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["cancelado", "No diste permiso"],
    ["caducado", "caducó"],
    ["error", "no respondió"],
  ])("al volver con %s lo explica", async (outcome, message) => {
    stubApi(routes());
    open(`/repositorios?github=${outcome}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("un resultado desconocido no se pinta", async () => {
    stubApi(routes());
    open("/repositorios?github=constructor");
    await screen.findByRole("button", { name: "Elegir repositorios en GitHub" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.body.textContent).not.toContain("constructor");
  });

  it("si GitHub no da ninguno, avisa de la aprobación de la organización", async () => {
    stubApi(routes());
    open("/repositorios?github=listo");
    expect(await screen.findByText(/su dueño tenga que aprobar la app/)).toBeInTheDocument();
  });
});

describe("si en GitHub nos quitaron el permiso (ADR-057, K5)", () => {
  const LOST = { ...CONNECTION, access: "removed" };
  const JOBS = { [`GET /workspaces/${WS}/jobs`]: { enabled: true, items: [] } };

  it("se explica, y un dueño vuelve a GitHub desde ahí", async () => {
    const connections = { enabled: true, items: [LOST] };
    const calls = stubApi(routes({ ...JOBS, [`GET ${API}/repositories`]: connections }));
    open();
    expect(await screen.findByText(/nos quitaron el permiso/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Analizar/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Volver a dar acceso en GitHub" }));
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith(AUTHORIZE));
    expect(calls).toContainEqual({ route: `POST ${API}/connect`, body: { install: true } });
  });

  it("al volver, el repositorio va a su proyecto de antes aunque haya otro elegido", async () => {
    const answers = routes({
      ...JOBS,
      [`GET ${API}/repositories`]: { enabled: true, items: [LOST] },
      [`GET ${API}/available`]: { items: [offer(1, "nova/web")] },
      [`POST ${API}/repositories`]: CONNECTION,
    });
    const calls = stubApi(answers);
    open();
    expect(await screen.findByText(/vuelve a su proyecto, web/)).toBeInTheDocument();
    await screen.findByRole("option", { name: "Tienda" });
    fireEvent.change(screen.getByLabelText("Guardar su mapa en"), { target: { value: EMPTY.id } });
    fireEvent.click(screen.getByRole("button", { name: "Conectar nova/web" }));
    await vi.waitFor(() =>
      expect(calls).toContainEqual({
        route: `POST ${API}/repositories`,
        body: { githubId: 1, projectId: PROJECT.id },
      }),
    );
  });

  it("una lista ya abierta se entera sola, y un fallo de red no la borra", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const list = `GET ${API}/repositories`;
    const answers = routes({
      ...JOBS,
      [list]: { enabled: true, items: [CONNECTION] },
      [`GET ${API}/available`]: { items: [offer(1, "nova/web", true)] },
    });
    stubApi(answers);
    open();
    expect(await screen.findByText(/Ya has conectado todos/)).not.toHaveTextContent("perdieron");
    answers[list] = failure(500);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(screen.getByText("nova/web")).toBeInTheDocument();
    answers[list] = { enabled: true, items: [LOST] };
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await screen.findByText(/nos quitaron el permiso/)).toBeInTheDocument();
    expect(await screen.findByText(/perdieron el permiso/)).toBeInTheDocument();
  });

  it("quien no es dueño lo ve, sin botón", async () => {
    const connections = { enabled: true, items: [LOST] };
    stubApi(routes({ ...JOBS, [`GET ${API}/repositories`]: connections }, "editor"));
    open();
    expect(await screen.findByText(/nos quitaron el permiso/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Volver a dar/ })).toBeNull();
  });

  it("con la app en pausa, dice que se reanudará sola", async () => {
    const connections = { enabled: true, items: [{ ...CONNECTION, access: "suspended" }] };
    stubApi(routes({ ...JOBS, [`GET ${API}/repositories`]: connections }));
    open();
    expect(await screen.findByText(/en pausa en GitHub/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Volver a dar/ })).toBeNull();
  });
});

describe("conectar y desconectar", () => {
  it("al conectar lee el análisis antes que la lista, para no decir que no lo hay", async () => {
    const answers = routes({
      [`GET /workspaces/${WS}/jobs`]: { enabled: true, items: [] },
      [`GET ${API}/available`]: { items: [offer(1, "nova/web")] },
      [`POST ${API}/repositories`]: CONNECTION,
    });
    const calls = stubApi(answers);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Conectar nova/web" }));
    const analyses = `GET /workspaces/${WS}/jobs`;
    const list = `GET ${API}/repositories`;
    // Solo esas dos: la lista de proyectos aún puede estar pidiéndose al conectar.
    const after = () => {
      const made = calls.map((call) => call.route);
      return made
        .slice(made.indexOf(`POST ${API}/repositories`) + 1)
        .filter((route) => route === analyses || route === list);
    };
    await vi.waitFor(() => expect(after()).toContain(list));
    expect(after()).toStrictEqual([analyses, list]);
  });

  const OFFERS = {
    items: [offer(1, "nova/web", true), offer(2, "nova/api"), offer(3, "nova/cli")],
  };

  it("conecta uno con un proyecto que no tiene repositorio", async () => {
    const calls = stubApi(
      routes({
        [`GET ${API}/repositories`]: { enabled: true, items: [CONNECTION] },
        [`GET ${API}/available`]: OFFERS,
        [`POST ${API}/repositories`]: CONNECTION,
      }),
    );
    open("/repositorios?github=listo");
    const select = await screen.findByLabelText("Guardar su mapa en");
    await screen.findByRole("option", { name: "Tienda" });
    expect(screen.queryByRole("option", { name: "web" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Conectar nova/web" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "API" } });
    expect(screen.queryByRole("button", { name: "Conectar nova/cli" })).toBeNull();
    fireEvent.change(select, { target: { value: EMPTY.id } });
    fireEvent.click(screen.getByRole("button", { name: "Conectar nova/api" }));
    await vi.waitFor(() =>
      expect(calls).toContainEqual({
        route: `POST ${API}/repositories`,
        body: { githubId: 2, projectId: EMPTY.id },
      }),
    );
  });

  it("explica una lista caducada", async () => {
    stubApi(
      routes({ [`GET ${API}/available`]: OFFERS, [`POST ${API}/repositories`]: failure(404) }),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Conectar nova/api" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La lista ha caducado");
  });

  it("con muchos, enseña una parte y pide buscar", async () => {
    const items = Array.from({ length: 1000 }, (_, i) => offer(i + 1, `nova/r${i}`));
    stubApi(routes({ [`GET ${API}/available`]: { items } }));
    open();
    expect(await screen.findByText(/Se ven 50 de 1000/)).toBeInTheDocument();
  });

  it("desconecta tras confirmar", async () => {
    const connected = { [`GET ${API}/repositories`]: { enabled: true, items: [CONNECTION] } };
    const calls = stubApi(
      routes({ ...connected, [`DELETE ${API}/repositories/${ID}`]: undefined }),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Desconectar nova/web" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, desconectar nova/web" }));
    await vi.waitFor(() =>
      expect(calls.map((call) => call.route)).toContain(`DELETE ${API}/repositories/${ID}`),
    );
  });
});

describe("quién y cuándo", () => {
  it("un lector ve lo conectado, sin poder cambiarlo", async () => {
    stubApi(
      routes({ [`GET ${API}/repositories`]: { enabled: true, items: [CONNECTION] } }, "viewer"),
    );
    open();
    expect(await screen.findByText("nova/web")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "web" })).toHaveAttribute(
      "href",
      `/w/${WS}/p/${PROJECT.id}`,
    );
    expect(screen.queryByRole("button", { name: /onectar/ })).toBeNull();
  });

  it("el workspace enlaza a los repositorios solo si hay GitHub", async () => {
    stubApi(routes());
    open("");
    expect(await screen.findByRole("link", { name: "Repositorios de GitHub" })).toBeInTheDocument();
  });

  it("sin GitHub no se ofrece", async () => {
    stubApi(routes({ [`GET ${API}/repositories`]: { enabled: false, items: [] } }));
    open("");
    await screen.findByRole("link", { name: "Tienda" });
    expect(screen.queryByRole("link", { name: "Repositorios de GitHub" })).toBeNull();
  });
});

const editing = (projects: string[]) => ({ enabled: true, projects, items: [] });

describe("activar los cambios del mapa (ADR-060)", () => {
  const EDITING = `GET /workspaces/${WS}/proposals`;
  const connected = { [`GET ${API}/repositories`]: { enabled: true, items: [CONNECTION] } };

  it("un dueño va a GitHub por la otra app", async () => {
    const calls = stubApi(
      routes({ ...connected, [EDITING]: editing([]), [`POST ${API}/edits`]: { url: AUTHORIZE } }),
    );
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Dar permiso en GitHub" }));
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith(AUTHORIZE));
    expect(calls).toContainEqual({ route: `POST ${API}/edits`, body: { install: true } });
  });

  it("al volver dice dónde está activado, o por qué no", async () => {
    const answers = routes({ ...connected, [EDITING]: editing([PROJECT.id]) });
    stubApi(answers);
    open("/repositorios?cambios=listo");
    expect(await screen.findByText("Activado en nova/web.")).toBeInTheDocument();
    cleanup();
    answers[EDITING] = editing([]);
    open("/repositorios?cambios=listo");
    expect(await screen.findByText(/no nos ha dado permiso/)).toBeInTheDocument();
    cleanup();
    open("/repositorios?cambios=cancelado");
    expect(await screen.findByRole("alert")).toHaveTextContent("No diste permiso");
  });

  it("no lo ve un editor, ni nadie si la API no lo ofrece", async () => {
    const calls = stubApi(routes({ ...connected, [EDITING]: editing([]) }, "editor"));
    open();
    await screen.findByText("nova/web");
    expect(calls.map((call) => call.route)).not.toContain(EDITING);
    cleanup();
    stubApi(routes({ ...connected, [EDITING]: { enabled: false, projects: [], items: [] } }));
    open();
    await screen.findByRole("heading", { name: "Conectar un repositorio" });
    expect(screen.queryByRole("heading", { name: /Corregir los mapas/ })).toBeNull();
  });
});
