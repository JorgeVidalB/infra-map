import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { createAppRouter } from "../router.tsx";
import { failure, stubApi } from "../test-api.ts";
import { createLocalService } from "../worker/service.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const IN_PROJECT = `/w/${WS}/p/${PROJECT}`;
const SHRINK = "Encoger el menú";
const GROW = "Ampliar el menú";

const SIGNED_IN = {
  "GET /auth/session": {
    user: { id: PROJECT, email: "ana@example.com", name: "Ana" },
    workspaces: [{ id: WS, name: "Equipo", role: "owner" }],
  },
  "GET /me/workspaces/summary": { items: [] },
  [`GET /workspaces/${WS}/projects`]: { items: [{ id: PROJECT, name: "Nova Store" }] },
  [`GET /workspaces/${WS}/projects/${PROJECT}/graph`]: example,
};

function renderAt(path: string) {
  history.replaceState(null, "", path);
  render(
    <RouterProvider
      router={createAppRouter(
        { api: createApiClient(), createService: createLocalService },
        createMemoryHistory({ initialEntries: [path] }),
      )}
    />,
  );
}

const menu = async () => within(await screen.findByRole("navigation", { name: "Principal" }));
const current = async () =>
  (await menu())
    .getAllByRole("link")
    .filter((link) => link.getAttribute("aria-current") === "page")
    .map((link) => link.textContent);

describe("menú lateral (ADR-071)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("sin sesión no sale", async () => {
    stubApi({ "GET /auth/session": failure(401) });
    renderAt("/");
    await screen.findAllByRole("link", { name: "Entrar" });
    expect(screen.queryByRole("navigation", { name: "Principal" })).toBeNull();
  });

  it.each([
    ["/", ["Dashboard"]],
    ["/w", ["Clientes"]],
    [`/w/${WS}`, ["Clientes"]],
    [`${IN_PROJECT}/entregas`, ["Entregas"]],
    [`${IN_PROJECT}/revisiones`, ["Revisiones"]],
  ])("en %s marca dónde se está", async (path, expected) => {
    stubApi(SIGNED_IN);
    renderAt(path);
    await menu();
    await vi.waitFor(async () => expect(await current()).toEqual(expected));
  });

  it("la barra de arriba lleva a la cuenta y deja salir", async () => {
    const calls = stubApi({ ...SIGNED_IN, "POST /auth/logout": undefined });
    renderAt("/cuenta");
    const bar = within(await screen.findByRole("navigation", { name: "Cuenta" }));
    expect(bar.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(bar.getByRole("button", { name: "Salir" }));
    await vi.waitFor(() => expect(calls.map(({ route }) => route)).toContain("POST /auth/logout"));
  });

  it("solo un proyecto añade sus entregas y sus revisiones", async () => {
    stubApi(SIGNED_IN);
    renderAt(IN_PROJECT);
    expect((await menu()).getByRole("link", { name: "Entregas" })).toHaveAttribute(
      "href",
      `${IN_PROJECT}/entregas`,
    );
  });

  it("fuera de un proyecto no las ofrece", async () => {
    stubApi(SIGNED_IN);
    renderAt("/w");
    expect((await menu()).queryByRole("link", { name: "Entregas" })).toBeNull();
  });

  it("sale encogido en el mapa, y cada sitio recuerda lo elegido", async () => {
    stubApi(SIGNED_IN);
    renderAt(IN_PROJECT);
    fireEvent.click(await screen.findByRole("button", { name: "Mapa" }));
    fireEvent.click(await screen.findByRole("button", { name: GROW }));
    expect(screen.getByRole("button", { name: SHRINK })).toBeInTheDocument();
    expect(localStorage.getItem("infra-map:menu-map")).toBe("full");
    fireEvent.click(screen.getByRole("button", { name: "Resumen" }));
    fireEvent.click(await screen.findByRole("button", { name: SHRINK }));
    fireEvent.click(screen.getByRole("button", { name: /^Mapa/ }));
    expect(await screen.findByRole("button", { name: SHRINK })).toBeInTheDocument();
    expect(localStorage.getItem("infra-map:menu")).toBe("compact");
  });

  it("un valor guardado que no vale se ignora", async () => {
    localStorage.setItem("infra-map:menu", "<b>x</b>");
    stubApi(SIGNED_IN);
    renderAt("/");
    expect(await screen.findByRole("button", { name: SHRINK })).toBeInTheDocument();
  });

  it("en pantallas estrechas se abre, se cierra con Esc y devuelve el foco", async () => {
    stubApi(SIGNED_IN);
    renderAt("/");
    const button = await screen.findByRole("button", { name: "Menú" });
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Menú" });
    expect(within(dialog).getByRole("button", { name: "Cerrar" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => expect(button).toHaveFocus());
  });
});
