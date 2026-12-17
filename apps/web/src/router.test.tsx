import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "./api/client.ts";
import { inThreadApiClient, TEST_ORIGIN } from "./api/test-api.ts";
import { createAppRouter } from "./router.tsx";
import { createLocalService } from "./worker/service.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const TOKEN = `im_${"t".repeat(43)}`;
const PROJECTS = JSON.stringify({ items: [{ id: PROJECT, name: "Nova Store", createdAt: "x" }] });

function fakeApi(status = 200) {
  return vi.fn<typeof fetch>(async (url) => {
    const path = String(url).slice(TEST_ORIGIN.length);
    if (status !== 200) return new Response("", { status });
    if (path === `/v1/workspaces/${WS}/projects`) return new Response(PROJECTS);
    if (path === `/v1/workspaces/${WS}/projects/${PROJECT}/graph`) return new Response(example);
    return new Response("", { status: 404 });
  });
}

function renderAt(path: string, api: ApiClient | undefined) {
  // La ruta también va a `window.location`: el visor lee la query de ahí (History API).
  history.replaceState(null, "", path);
  const router = createAppRouter(
    { api, createService: createLocalService },
    createMemoryHistory({ initialEntries: [path] }),
  );
  return render(<RouterProvider router={router} />);
}

async function connect() {
  fireEvent.change(await screen.findByLabelText("Token"), { target: { value: TOKEN } });
  fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
}

beforeEach(() => {
  history.replaceState(null, "", "/");
});

describe("rutas (ADR-034, D5)", () => {
  it("la portada ofrece abrir un workspace solo si el build tiene API", async () => {
    const { unmount } = renderAt("/", undefined);
    expect(await screen.findByRole("heading", { name: "Abre un graph.json" })).toBeInTheDocument();
    expect(screen.queryByLabelText("O abre un workspace de la API")).toBeNull();
    unmount();
    renderAt("/", inThreadApiClient(fakeApi()));
    expect(await screen.findByLabelText("O abre un workspace de la API")).toBeInTheDocument();
  });

  it("valida el id del workspace antes de navegar", async () => {
    renderAt("/", inThreadApiClient(fakeApi()));
    fireEvent.change(await screen.findByLabelText("O abre un workspace de la API"), {
      target: { value: "../admin" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(await screen.findByText(/es un UUID/)).toBeInTheDocument();
  });

  it.each([`/w/no-es-uuid`, `/w/${WS}/p/x`, "/otra"])("%s no existe", async (path) => {
    renderAt(path, inThreadApiClient(fakeApi()));
    expect(
      await screen.findByRole("heading", { name: "Esta página no existe" }),
    ).toBeInTheDocument();
  });

  it("sin API en el build, /w/… no existe", async () => {
    renderAt(`/w/${WS}`, undefined);
    expect(
      await screen.findByRole("heading", { name: "Esta página no existe" }),
    ).toBeInTheDocument();
  });

  it("pide el token, lo vacía del campo y lista los proyectos", async () => {
    const fetchMock = fakeApi();
    renderAt(`/w/${WS}`, inThreadApiClient(fetchMock));
    await connect();
    expect(await screen.findByRole("link", { name: /Nova Store/ })).toHaveAttribute(
      "href",
      `/w/${WS}/p/${PROJECT}`,
    );
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(sessionStorage.length + localStorage.length).toBe(0);
  });

  it("si la API rechaza el token, lo vuelve a pedir y lo dice", async () => {
    renderAt(`/w/${WS}`, inThreadApiClient(fakeApi(401)));
    await connect();
    expect(await screen.findByText(/La API rechazó el token/)).toBeInTheDocument();
  });

  it("abre el último grafo del proyecto con la vista de la URL", async () => {
    const api = inThreadApiClient(fakeApi());
    await api.setToken(TOKEN);
    renderAt(`/w/${WS}/p/${PROJECT}?vista=nova&nodo=web`, api);
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
    expect(await screen.findByText("Nivel 2 · Contenedores")).toBeInTheDocument();
    expect(location.pathname).toBe(`/w/${WS}/p/${PROJECT}`);
    expect(location.search).toBe("?vista=nova&nodo=web");
  });

  it("un fallo de la API se explica sin citar la respuesta", async () => {
    const api = inThreadApiClient(fakeApi(403));
    await api.setToken(TOKEN);
    renderAt(`/w/${WS}/p/${PROJECT}`, api);
    expect(
      await screen.findByRole("heading", { name: "No se pudo abrir el proyecto" }),
    ).toBeInTheDocument();
    expect(screen.getByText("el token no tiene permiso de lectura")).toBeInTheDocument();
  });
});
