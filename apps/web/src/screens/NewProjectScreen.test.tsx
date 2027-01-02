import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { leaveTo } from "../navigation/external.ts";
import { createAppRouter } from "../router.tsx";
import { failure, stubApi, type Routes } from "../test-api.ts";
import { createLocalService } from "../worker/service.ts";
import { readNewProject, saveNewProject, type NewProject } from "./new-project.ts";

// Crear un proyecto desde cero (ADR-063): los pasos y la vuelta de GitHub.

vi.mock(import("../navigation/external.ts"), () => ({ leaveTo: vi.fn<typeof leaveTo>() }));

const WS = "11111111-2222-4333-8444-555555555555";
const ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const PROJECT = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "tienda" };
const API = `/workspaces/${WS}`;
const AUTHORIZE = "https://github.com/login/oauth/authorize?client_id=x";
const PIECES = { web: true, api: "api-go" } as const;
const CONNECTION = {
  id: ID,
  githubId: 5,
  fullName: "nova/tienda",
  access: "ok",
  project: PROJECT,
  connectedAt: "2027-01-02T12:00:00.000Z",
};
const START = `POST ${API}/projects/${PROJECT.id}/start`;

const offer = (githubId: number, fullName: string) => ({
  githubId,
  fullName,
  private: true,
  connected: false,
});
const editing = (...projects: string[]) => ({ enabled: true, projects, items: [] });

function routes(extra: Routes = {}, role = "owner"): Routes {
  return {
    "GET /auth/session": {
      user: { id: ID, email: "ana@example.com", name: "Ana" },
      workspaces: [{ id: WS, name: "Equipo", role }],
    },
    [`GET ${API}/projects`]: { items: [] },
    [`GET ${API}/jobs`]: { enabled: true, items: [] },
    [`GET ${API}/proposals`]: editing(),
    [`GET ${API}/github/repositories`]: { enabled: true, items: [] },
    [`GET ${API}/github/available`]: { items: [] },
    [`POST ${API}/github/connect`]: { url: AUTHORIZE },
    [`POST ${API}/github/edits`]: { url: AUTHORIZE },
    [`POST ${API}/start/preview`]: { files: ["README.md", "web/package.json", "api/go.mod"] },
    ...extra,
  };
}

function open(path = "/nuevo") {
  const router = createAppRouter(
    { api: createApiClient(), createService: createLocalService },
    createMemoryHistory({ initialEntries: [`/w/${WS}${path}`] }),
  );
  render(<RouterProvider router={router} />);
  return router;
}

const save = (more: Partial<NewProject> = {}) =>
  saveNewProject(WS, { name: "tienda", pieces: PIECES, created: true, ...more });
const button = (name: string) => screen.findByRole("button", { name });
const press = async (name: string) => fireEvent.click(await button(name));

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(leaveTo).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("elegir", () => {
  it("nombre y piezas, los archivos y el enlace de GitHub ya relleno", async () => {
    const calls = stubApi(routes());
    open();
    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "tienda" } });
    fireEvent.click(screen.getByRole("radio", { name: /API en Go/ }));
    await press("Ver qué se creará");
    expect(await screen.findByText("api/go.mod")).toBeInTheDocument();
    expect(calls).toContainEqual({ route: `POST ${API}/start/preview`, body: PIECES });
    await press("Continuar");
    const link = await screen.findByRole("link", { name: "Crear el repositorio en GitHub" });
    const url = new URL(link.getAttribute("href") ?? "");
    expect(url.origin + url.pathname).toBe("https://github.com/new");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      name: "tienda",
      visibility: "private",
    });
    expect(readNewProject(WS)).toMatchObject({ name: "tienda", pieces: PIECES, created: false });
  });

  it("sin ninguna pieza no se puede seguir", async () => {
    stubApi(routes());
    open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Web/ }));
    expect(await button("Ver qué se creará")).toBeDisabled();
    expect(screen.getByText(/al menos una pieza/)).toBeInTheDocument();
  });
});

describe("los pasos en GitHub", () => {
  it("la vuelta de GitHub sigue aquí, y elige el repositorio con ese nombre", async () => {
    save();
    const answers = routes({
      [`GET ${API}/github/available`]: { items: [offer(4, "nova/web"), offer(5, "nova/Tienda")] },
      [`POST ${API}/github/repositories`]: CONNECTION,
    });
    const calls = stubApi(answers);
    const router = open("/repositorios?github=listo");
    expect(await screen.findByLabelText("Repositorio que acabas de crear")).toHaveValue("5");
    // Ya solo hace falta usarlo: dar acceso a otro queda plegado.
    expect(screen.getByText("Dar acceso de lectura").closest("details")).not.toHaveAttribute(
      "open",
    );
    expect(router.state.location.pathname).toBe(`/w/${WS}/nuevo`);
    answers[`GET ${API}/github/repositories`] = { enabled: true, items: [CONNECTION] };
    await press("Usar este repositorio");
    await press("Dar permiso para escribir");
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith(AUTHORIZE));
    expect(calls).toContainEqual({
      route: `POST ${API}/github/repositories`,
      body: { githubId: 5 },
    });
    expect(calls).toContainEqual({ route: `POST ${API}/github/edits`, body: { install: true } });
  });

  it("si aún no lo vemos, no elige otro por su cuenta", async () => {
    save();
    stubApi(routes({ [`GET ${API}/github/available`]: { items: [offer(4, "nova/web")] } }));
    open();
    expect(await screen.findByText(/Todavía no vemos «tienda»/)).toBeInTheDocument();
    expect(await button("Usar este repositorio")).toBeDisabled();
    expect((await button("Dar acceso de lectura")).closest("details")).toBeNull();
    await press("Dar acceso de lectura");
    await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith(AUTHORIZE));
  });

  it.each([
    ["github=cancelado", { created: true }, "No diste permiso"],
    ["cambios=caducado", { githubId: 5 }, "caducó"],
  ])("con ?%s lo explica", async (query, more, message) => {
    save(more);
    stubApi(routes({ [`GET ${API}/github/repositories`]: { enabled: true, items: [CONNECTION] } }));
    open(`/repositorios?${query}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });
});

/** Con los dos permisos dados. */
const ready = (extra: Routes = {}) =>
  routes({
    [`GET ${API}/github/repositories`]: { enabled: true, items: [CONNECTION] },
    [`GET ${API}/proposals`]: editing(PROJECT.id),
    ...extra,
  });

describe("crear los archivos", () => {
  it("los pide, olvida lo elegido y abre el proyecto", async () => {
    save({ githubId: 5 });
    const calls = stubApi(ready({ [START]: undefined }));
    const router = open();
    await press("Crear los archivos");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/w/${WS}/p/${PROJECT.id}`));
    expect(calls).toContainEqual({ route: START, body: PIECES });
    expect(readNewProject(WS)).toBeUndefined();
  });

  it("si el repositorio ya tenía algo, lo dice y ofrece añadir piezas", async () => {
    save({ githubId: 5 });
    stubApi(
      ready({
        [START]: failure(409, "repository_not_empty"),
        [`GET ${API}/github/available`]: { items: [offer(5, "nova/tienda")] },
      }),
    );
    open();
    await press("Crear los archivos");
    expect(await screen.findByRole("alert")).toHaveTextContent("ya tiene archivos");
    expect(screen.getByRole("link", { name: "tienda" })).toHaveAttribute(
      "href",
      `/w/${WS}/p/${PROJECT.id}`,
    );
    expect(readNewProject(WS)).toMatchObject({ githubId: 5 });
    expect(screen.queryByText(/Todo listo/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Crear los archivos" })).toBeNull();
    await press("Usar otro repositorio");
    expect(await screen.findByLabelText("Repositorio que acabas de crear")).toBeInTheDocument();
  });
});

describe("quién y dónde", () => {
  it("solo se ofrece a un dueño, y con la app que escribe", async () => {
    stubApi(routes());
    open("");
    await screen.findByRole("link", { name: "Conectar un repositorio" });
    const main = within(screen.getByRole("main"));
    expect(await main.findByRole("link", { name: "Crear un proyecto" })).toHaveAttribute(
      "href",
      `/w/${WS}/nuevo`,
    );
    cleanup();
    stubApi(routes({ [`GET ${API}/proposals`]: { enabled: false, projects: [], items: [] } }));
    open("");
    await screen.findByRole("link", { name: "Conectar un repositorio" });
    expect(screen.queryByRole("link", { name: "Crear un proyecto" })).toBeNull();
    cleanup();
    stubApi(routes({}, "editor"));
    open();
    expect(
      await screen.findByRole("heading", { name: "Esta página no existe" }),
    ).toBeInTheDocument();
  });

  it("no se fía de lo guardado en la pestaña", () => {
    const key = "infra-map:proyecto-nuevo";
    const good = { workspaceId: WS, name: "tienda", web: true, api: null, created: true };
    const read = (data: unknown) => {
      sessionStorage.setItem(key, typeof data === "string" ? data : JSON.stringify(data));
      return readNewProject(WS);
    };
    expect(read(good)).toMatchObject({ name: "tienda", created: true });
    expect(read({ ...good, api: "otra", githubId: "5" })).toStrictEqual({
      name: "tienda",
      pieces: { web: true, api: null },
      created: true,
      githubId: undefined,
    });
    expect(
      [
        "{",
        "null",
        { ...good, workspaceId: ID },
        { ...good, name: "a/b" },
        { ...good, web: false },
      ].map(read),
    ).toStrictEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
