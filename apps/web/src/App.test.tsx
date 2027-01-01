import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { App } from "./App.tsx";
import { createLocalService } from "./worker/service.ts";

// jsdom no tiene Web Workers: el mismo servicio corre en el hilo de los tests.
const renderApp = () => render(<App createService={createLocalService} />);

const asFile = (text: string, name = "graph.json") =>
  new File([text], name, { type: "application/json" });

/** Nova Store con un nodo de nivel 1 cuyo texto intenta inyectar HTML. */
function hostileGraph(): string {
  const graph = JSON.parse(example) as {
    nodes: { id: string; name: string; tech?: { name: string }[] }[];
  };
  const node = graph.nodes.find((candidate) => candidate.id === "stripe");
  if (!node) throw new Error("el ejemplo no tiene stripe");
  node.name = '<img src=x onerror="alert(1)">';
  node.tech = [{ name: "<script>alert(1)</script>" }];
  return JSON.stringify(graph);
}

function chooseFile(file: File) {
  const input = screen.getByLabelText<HTMLInputElement>("Elegir archivo");
  fireEvent.change(input, { target: { files: [file] } });
}

/** Pasa del informe, que se abre primero (tarea 6B.1), al mapa. */
async function openMap() {
  fireEvent.click(await screen.findByRole("button", { name: "Mapa" }));
}

/** Barra lateral (tarea 4.5). */
const sidebar = () => within(screen.getByRole("complementary", { name: "Proyecto" }));

beforeEach(() => {
  // jsdom comparte la URL entre tests.
  history.replaceState(null, "", "/");
});

describe("App (tareas 4.1 y 4.2)", () => {
  it("muestra el nombre del producto y la pantalla de carga", () => {
    renderApp();
    expect(screen.getByRole("heading", { name: "Infra Map" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Entiende cómo está hecho tu software" }),
    ).toBeInTheDocument();
  });

  it("carga un archivo elegido y pinta el nivel 1 en el lienzo", async () => {
    const { container } = renderApp();
    chooseFile(asFile(example));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
    await openMap();
    expect(await screen.findByText("Clientes")).toBeInTheDocument();
    expect(screen.getByText("Nivel 1 · Sistema")).toBeInTheDocument();
    expect(container.querySelectorAll(".react-flow__node")).toHaveLength(5);
  });

  it("carga un archivo soltado en la zona de arrastre", async () => {
    renderApp();
    fireEvent.drop(screen.getByTestId("drop-zone"), {
      dataTransfer: { files: [asFile(example)] },
    });
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
  });

  it("entra en un nodo de nivel 1, ve el nivel 2 y vuelve a subir", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /Infra Map/ }));
    await openMap();
    const system = await screen.findByRole("button", { name: /infra-map.*Entrar/ });
    fireEvent.click(system);
    expect(await screen.findByText("Analizador (CLI)")).toBeInTheDocument();
    expect(screen.getByText("Nivel 2 · Contenedores")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "← Subir un nivel" }));
    expect(await screen.findByText("Nivel 1 · Sistema")).toBeInTheDocument();
    expect(screen.queryByText("Analizador (CLI)")).toBeNull();
  });

  it("abre los ejemplos y permite abrir otro", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /Infra Map/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "infra-map" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir otro" }));
    fireEvent.click(screen.getByRole("button", { name: "Ver un proyecto de ejemplo" }));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
  });

  it("muestra los errores con su ruta y permite volver", async () => {
    renderApp();
    chooseFile(asFile('{"schemaVersion": "0.2.0", "nodes": []}', "roto.json"));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("roto.json no es un graph.json válido")).toBeInTheDocument();
    expect(within(alert).getAllByText("/").length).toBeGreaterThan(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Probar con otro archivo" }));
    expect(
      screen.getByRole("heading", { name: "Entiende cómo está hecho tu software" }),
    ).toBeInTheDocument();
  });

  it("no cita el contenido de un archivo que no es JSON", async () => {
    renderApp();
    chooseFile(asFile("CONTENIDO-PRIVADO {", "malo.json"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("CONTENIDO-PRIVADO");
  });

  it("pinta el texto del grafo como texto en el lienzo, nunca como HTML (ADR-009)", async () => {
    const { container } = renderApp();
    chooseFile(asFile(hostileGraph()));
    await openMap();
    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    // En el lienzo y en el stack de la barra lateral (tarea 4.5).
    expect(screen.getAllByText("<script>alert(1)</script>").length).toBeGreaterThan(0);
    expect(sidebar().getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tarea 4.3: zoom por niveles (ADR-023)
// ---------------------------------------------------------------------------

/** Entra en un nodo con el botón de su tarjeta. */
async function enter(nodeId: string) {
  const node = await screen.findByTestId(`node-${nodeId}`);
  fireEvent.click(within(node).getByRole("button"));
}

const level = (text: string) => screen.findByText(text);
const trail = () => within(screen.getByRole("navigation", { name: "Ruta" }));

async function openNovaStore() {
  renderApp();
  fireEvent.click(screen.getByRole("button", { name: "Ver un proyecto de ejemplo" }));
  await openMap();
  await level("Nivel 1 · Sistema");
}

/** Nova Store hasta el nivel 4: Nova Store › Tienda web › Auth y sesión. */
async function goToLevel4() {
  await openNovaStore();
  await enter("nova");
  await level("Nivel 2 · Contenedores");
  await enter("web");
  await level("Nivel 3 · Componentes");
  await enter("auth");
  await level("Nivel 4 · Detalle");
}

function pressEscape(target: Element | Document = document) {
  fireEvent.keyDown(target, { key: "Escape" });
}

/** "Atrás" del navegador: jsdom dispara `popstate` en una tarea aparte. */
async function goBack() {
  await act(async () => {
    history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe("zoom por niveles (tarea 4.3)", () => {
  it("navega Nova Store hasta el nivel 4 con la URL y el breadcrumb al día (N1, N2, N4)", async () => {
    await goToLevel4();
    expect(await screen.findByTestId("node-provider")).toBeInTheDocument();
    expect(location.search).toBe("?ejemplo=nova-store&vista=auth");
    const crumbs = trail();
    expect(crumbs.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Nova Store · contexto",
      "/Nova Store",
      "/Tienda web",
      "/Auth y sesión",
    ]);
    // La actual no es un botón y lleva aria-current.
    expect(crumbs.getByText("Auth y sesión")).toHaveAttribute("aria-current", "page");
    expect(crumbs.queryByRole("button", { name: "Auth y sesión" })).toBeNull();
    expect(crumbs.getAllByRole("button")).toHaveLength(3);
  });

  it("no entra en un nodo sin hijos ni en un ref (los selecciona, tarea 4.4)", async () => {
    await openNovaStore();
    await enter("nova");
    await enter("web");
    await level("Nivel 3 · Componentes");
    const entering = { name: /Entrar/ };
    expect(within(screen.getByTestId("node-router")).queryByRole("button", entering)).toBeNull();
    const refs = document.querySelectorAll(".im-node-ref");
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      const button = within(ref as HTMLElement).getByRole("button");
      expect(button).toHaveAttribute("aria-pressed", "false");
      expect(button.textContent).not.toContain("Entrar");
    }
  });

  it("vuelve por las migas y el foco vuelve al nodo del que se venía (N2)", async () => {
    await goToLevel4();
    fireEvent.click(trail().getByRole("button", { name: "Nova Store" }));
    await level("Nivel 2 · Contenedores");
    // Al subir queda seleccionado el nodo del que se venía (tarea 4.4).
    expect(location.search).toBe("?ejemplo=nova-store&vista=nova&nodo=web");
    await waitFor(() => {
      expect(within(screen.getByTestId("node-web")).getByRole("button")).toHaveFocus();
    });
    fireEvent.click(trail().getByRole("button", { name: "Nova Store · contexto" }));
    await level("Nivel 1 · Sistema");
    expect(location.search).toBe("?ejemplo=nova-store&nodo=nova");
    await waitFor(() => {
      expect(within(screen.getByTestId("node-nova")).getByRole("button")).toHaveFocus();
    });
  });

  it("Esc sube un nivel, salvo en un campo de texto o con un diálogo abierto (N3)", async () => {
    await goToLevel4();
    pressEscape();
    await level("Nivel 3 · Componentes");
    await waitFor(() => {
      expect(within(screen.getByTestId("node-auth")).getByRole("button")).toHaveFocus();
    });

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    pressEscape(input);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    pressEscape();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText("Nivel 3 · Componentes")).toBeInTheDocument();
    input.remove();
    dialog.remove();

    pressEscape();
    await level("Nivel 2 · Contenedores");
    pressEscape();
    await level("Nivel 1 · Sistema");
    // En la raíz, Esc no hace nada.
    pressEscape();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText("Nivel 1 · Sistema")).toBeInTheDocument();
  });

  it('"atrás" del navegador sube por las vistas visitadas (N4, popstate)', async () => {
    await goToLevel4();
    await goBack();
    await level("Nivel 3 · Componentes");
    expect(location.search).toBe("?ejemplo=nova-store&vista=web");
    await goBack();
    await level("Nivel 2 · Contenedores");
    await goBack();
    await level("Nivel 1 · Sistema");
    // Antes del mapa estaba el informe y, antes del ejemplo, la pantalla de carga.
    await goBack();
    expect(await screen.findByRole("region", { name: "Estado del proyecto" })).toBeInTheDocument();
    await goBack();
    expect(
      await screen.findByRole("heading", { name: "Entiende cómo está hecho tu software" }),
    ).toBeInTheDocument();
  });

  it("con un archivo, la URL no lleva el grafo pero 'atrás' funciona", async () => {
    renderApp();
    chooseFile(asFile(example));
    await openMap();
    await level("Nivel 1 · Sistema");
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    expect(location.search).toBe("");
    await goBack();
    await level("Nivel 1 · Sistema");
  });

  it("abre el ejemplo y la vista de un enlace", async () => {
    history.replaceState(null, "", "/?ejemplo=nova-store&vista=auth");
    renderApp();
    await level("Nivel 4 · Detalle");
    expect(screen.getByTestId("node-provider")).toBeInTheDocument();
  });
});

describe("parámetros de URL hostiles (tarea 4.3, ADR-009)", () => {
  /** Sin un ejemplo de la lista no se abre nada y la URL se limpia. */
  const nothing = [
    "?vista=web",
    "?ejemplo=../../etc/passwd",
    "?ejemplo=https://evil.example/graph.json",
    "?ejemplo=__proto__",
    "?ejemplo=NOVA-STORE",
  ];

  /** Con el ejemplo, la vista inválida o inexistente pasa a la raíz y la URL se corrige. */
  const corrected: [string, string][] = [
    ["?ejemplo=nova-store&vista=%3Cscript%3Ealert(1)%3C%2Fscript%3E", "?ejemplo=nova-store"],
    ["?ejemplo=nova-store&vista=javascript:alert(1)", "?ejemplo=nova-store"],
    ["?ejemplo=nova-store&vista=no-existe", "?ejemplo=nova-store&pantalla=mapa"],
    [`?ejemplo=nova-store&vista=${"a".repeat(201)}`, "?ejemplo=nova-store"],
    ["?ejemplo=nova-store&vista=router", "?ejemplo=nova-store&pantalla=mapa"],
    ["?ejemplo=nova-store&vista=web&otro=1", "?ejemplo=nova-store&vista=web"],
  ];

  it.each(nothing)("%s no abre nada", (search) => {
    history.replaceState(null, "", `/${search}`);
    renderApp();
    expect(
      screen.getByRole("heading", { name: "Entiende cómo está hecho tu software" }),
    ).toBeInTheDocument();
    expect(location.search).toBe("");
  });

  it.each(corrected)("%s → %s", async (search, expected) => {
    history.replaceState(null, "", `/${search}`);
    const { container } = renderApp();
    await screen.findByRole("heading", { name: "Nova Store" });
    await waitFor(() => expect(location.search).toBe(expected));
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).not.toContain("alert(1)");
  });
});

type Animate = (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation;

const animate = vi.fn<Animate>(
  () => ({ finished: Promise.resolve(), cancel: () => {} }) as unknown as Animation,
);
const originalAnimate = HTMLElement.prototype.animate;

function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({ matches: reduce && query.includes("reduce") })),
  );
}

function animationDurations() {
  return animate.mock.calls.map(([, options]) => options.duration);
}

describe("transición entre vistas (tarea 4.3, N5)", () => {
  beforeEach(() => {
    animate.mockClear();
    HTMLElement.prototype.animate = animate as unknown as typeof originalAnimate;
  });

  afterEach(() => {
    HTMLElement.prototype.animate = originalAnimate;
    vi.unstubAllGlobals();
  });

  it("anima la salida y la llegada como el mock", async () => {
    stubReducedMotion(false);
    await openNovaStore();
    await enter("nova");
    // La cabecera cambia en cuanto llega la vista; el lienzo, al terminar la salida.
    await level("Nivel 2 · Contenedores");
    await waitFor(() => expect(animationDurations()).toEqual([230, 300]));
    expect(await screen.findByTestId("node-web")).toBeInTheDocument();
  });

  it("sin animación con prefers-reduced-motion", async () => {
    stubReducedMotion(true);
    await goToLevel4();
    pressEscape();
    await level("Nivel 3 · Componentes");
    expect(animate).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Tarea 4.4: panel de detalle (ADR-024)
// ---------------------------------------------------------------------------

const panel = () => within(screen.getByRole("complementary", { name: "Detalle del nodo" }));
async function panelTitle(name: string) {
  const aside = await screen.findByRole("complementary", { name: "Detalle del nodo" });
  return within(aside).findByRole("heading", { level: 3, name });
}

/** Selecciona un nodo sin hijos (o ref) con el botón de su tarjeta. */
async function select(nodeId: string) {
  const node = await screen.findByTestId(`node-${nodeId}`);
  fireEvent.click(within(node).getByRole("button"));
}

describe("panel de detalle (tarea 4.4)", () => {
  it("sin selección muestra el nodo de la vista; en la raíz, el sistema (D1)", async () => {
    await openNovaStore();
    expect(await panelTitle("Nova Store")).toBeInTheDocument();
    expect(panel().getByText(/Sistema · vista actual/)).toBeInTheDocument();
    await enter("nova");
    await enter("web");
    expect(await panelTitle("Tienda web")).toBeInTheDocument();
    expect(panel().getByText("React 18")).toBeInTheDocument();
    expect(panel().getByText(/cambios en 7 días/)).toBeInTheDocument();
  });

  it("selecciona un nodo sin hijos, lo lleva a la URL y lo deselecciona (D2, D5)", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    await select("redis");
    expect(await panelTitle("Redis")).toBeInTheDocument();
    expect(panel().getByText("ElastiCache Redis 7")).toBeInTheDocument();
    expect(panel().getByText("Hallazgos por lente")).toBeInTheDocument();
    expect(within(screen.getByTestId("node-redis")).getByRole("button")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(location.search).toBe("?ejemplo=nova-store&vista=nova&nodo=redis");
    // Otro clic deselecciona: vuelve el nodo de la vista.
    await select("redis");
    expect(await panelTitle("Nova Store")).toBeInTheDocument();
    expect(location.search).toBe("?ejemplo=nova-store&vista=nova");
    // Un clic en el fondo también.
    await select("redis");
    await panelTitle("Redis");
    fireEvent.click(document.querySelector(".react-flow__pane") as Element);
    expect(await panelTitle("Nova Store")).toBeInTheDocument();
  });

  it("un ref se selecciona pero no se puede entrar desde el panel", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    await select("stripe");
    expect(await panelTitle("Stripe")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /Entrar/ })).toBeNull();
  });

  it("al subir, el panel muestra el nodo del que se venía y deja entrar de nuevo", async () => {
    await openNovaStore();
    await enter("nova");
    await enter("web");
    await level("Nivel 3 · Componentes");
    pressEscape();
    expect(await panelTitle("Tienda web")).toBeInTheDocument();
    fireEvent.click(panel().getByRole("button", { name: "Entrar en Tienda web" }));
    expect(await level("Nivel 3 · Componentes")).toBeInTheDocument();
    expect(location.search).toBe("?ejemplo=nova-store&vista=web");
  });

  it("abre el nodo de un enlace", async () => {
    history.replaceState(null, "", "/?ejemplo=nova-store&vista=nova&nodo=redis");
    renderApp();
    expect(await panelTitle("Redis")).toBeInTheDocument();
  });

  it.each([
    ["root", "?ejemplo=nova-store&vista=nova"],
    ["%3Cscript%3E", "?ejemplo=nova-store&vista=nova"],
    ["auth", "?ejemplo=nova-store&vista=nova"],
    ["no-existe", "?ejemplo=nova-store&vista=nova"],
    ["a".repeat(201), "?ejemplo=nova-store&vista=nova"],
  ])("descarta nodo=%s si no tiene forma de id o no está en la vista", async (node, expected) => {
    history.replaceState(null, "", `/?ejemplo=nova-store&vista=nova&nodo=${node}`);
    renderApp();
    expect(await panelTitle("Nova Store")).toBeInTheDocument();
    await waitFor(() => expect(location.search).toBe(expected));
  });

  it("pinta el texto del grafo como texto en el panel (ADR-009)", async () => {
    const { container } = renderApp();
    chooseFile(asFile(hostileGraph()));
    await openMap();
    await level("Nivel 1 · Sistema");
    await select("stripe");
    expect(
      await panel().findByRole("heading", { level: 3, name: '<img src=x onerror="alert(1)">' }),
    ).toBeInTheDocument();
    expect(panel().getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});

/** Nova Store con URL en el primer repo. */
function withRepoUrl(): string {
  const graph = JSON.parse(example) as { analysis: { sources: { url?: string }[] } };
  const [first] = graph.analysis.sources;
  if (!first) throw new Error("el ejemplo no tiene repos");
  first.url = "https://example.com/nova-web";
  return JSON.stringify(graph);
}

describe("App: barra lateral (tarea 4.5)", () => {
  it("muestra el proyecto, sus repos con ref @ commit y los nodos por tipo (B1, B2)", async () => {
    renderApp();
    chooseFile(asFile(example));
    await openMap();
    await screen.findByText("Clientes");
    const side = sidebar();
    expect(side.getByRole("heading", { name: "Proyecto" })).toBeInTheDocument();
    expect(side.getByRole("heading", { name: "Repositorios · 3" })).toBeInTheDocument();
    expect(side.getByText("nova-web")).toBeInTheDocument();
    expect(side.getByText(/^main @ a1c9f3e · \d+ nodos?$/)).toBeInTheDocument();
    expect(side.getByText("Sistema")).toBeInTheDocument();
    // Sin URL en el contrato, el repo no es un enlace.
    expect(side.queryByRole("link")).toBeNull();
  });

  it("enlaza el repo con su URL en otra pestaña y sin referrer (B2, ADR-009)", async () => {
    renderApp();
    chooseFile(asFile(withRepoUrl()));
    await openMap();
    await screen.findByText("Clientes");
    const link = sidebar().getByRole("link", { name: "nova-web" });
    expect(link).toHaveAttribute("href", "https://example.com/nova-web");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("muestra 24 tecnologías y +N despliega el resto (B3)", async () => {
    renderApp();
    chooseFile(asFile(example));
    await openMap();
    await screen.findByText("Clientes");
    const side = sidebar();
    const heading = side.getByRole("heading", { name: /^Stack detectado · \d+$/ });
    const total = Number(heading.textContent?.split("· ")[1]);
    const chips = () => side.getAllByTitle(/^Usada en \d+ nodos?$/);
    expect(chips()).toHaveLength(24);
    const more = side.getByRole("button", { name: `Ver ${total - 24} tecnologías más` });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    expect(chips()).toHaveLength(total);
    expect(side.queryByRole("button", { name: /^Ver \d+ tecnologías más$/ })).toBeNull();
  });

  it("en pantallas estrechas se pliega y despliega con un botón (B5)", async () => {
    renderApp();
    chooseFile(asFile(example));
    await openMap();
    await screen.findByText("Clientes");
    const toggle = sidebar().getByRole("button", { name: "Ver proyecto, repos y stack" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(sidebar().getByRole("button", { name: "Ocultar proyecto" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});

const lenses = () => within(screen.getByRole("group", { name: "Lente" }));
const lensButton = (name: RegExp) => lenses().getByRole("button", { name });
const isDimmed = (nodeId: string) =>
  screen.getByTestId(`node-${nodeId}`).classList.contains("im-node-dim");

describe("selector de lentes (tarea 5.4, ADR-030)", () => {
  it("con Todo no atenúa nada; una lente atenúa los nodos sin datos (W2)", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    expect(lensButton(/^Todo/)).toHaveAttribute("aria-pressed", "true");
    expect(isDimmed("gateway")).toBe(false);
    fireEvent.click(lensButton(/^Datos/));
    expect(lensButton(/^Datos/)).toHaveAttribute("aria-pressed", "true");
    expect(lensButton(/^Todo/)).toHaveAttribute("aria-pressed", "false");
    // gateway no tiene hallazgos de datos ni aristas `sql`, `fk` o `queue`; db y redis, sí.
    expect(isDimmed("gateway")).toBe(true);
    expect(
      within(screen.getByTestId("node-gateway")).getByText(/Sin datos en la lente Datos/),
    ).toBeInTheDocument();
    expect(isDimmed("db")).toBe(false);
    expect(isDimmed("redis")).toBe(false);
    // Un nodo atenuado se sigue pudiendo seleccionar.
    await select("gateway");
    expect(await panelTitle("API Gateway")).toBeInTheDocument();
  });

  it("muestra el estado y las alertas de la lente en el nodo y en el selector (W4)", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    fireEvent.click(lensButton(/^Despliegue/));
    const worker = within(screen.getByTestId("node-worker"));
    expect(worker.getByText(/Estado en despliegue: Falla/)).toBeInTheDocument();
    expect(screen.getByTestId("node-worker")).toHaveTextContent("1 alerta.");
    expect(lensButton(/^Despliegue/)).toHaveTextContent(/1\s*alerta/);
    // Con Todo vuelve el estado global.
    fireEvent.click(lensButton(/^Todo/));
    expect(within(screen.getByTestId("node-worker")).getByText(/^Estado:/)).toBeInTheDocument();
  });

  it("lleva la lente a la URL sin añadir entradas al historial (W3)", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    const entries = history.length;
    fireEvent.click(lensButton(/^Comunicación/));
    expect(location.search).toBe("?ejemplo=nova-store&vista=nova&lente=comunicacion");
    expect(history.length).toBe(entries);
    fireEvent.click(lensButton(/^Todo/));
    expect(location.search).toBe("?ejemplo=nova-store&vista=nova");
  });

  it('"atrás" mantiene la lente elegida y corrige la URL', async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    await enter("web");
    await level("Nivel 3 · Componentes");
    fireEvent.click(lensButton(/^Seguridad/));
    await goBack();
    await level("Nivel 2 · Contenedores");
    expect(lensButton(/^Seguridad/)).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(location.search).toBe("?ejemplo=nova-store&vista=nova&lente=seguridad"),
    );
  });

  it("abre la lente de un enlace; una lente desconocida es Todo", async () => {
    history.replaceState(null, "", "/?ejemplo=nova-store&vista=nova&lente=comunicacion");
    renderApp();
    await level("Nivel 2 · Contenedores");
    expect(lensButton(/^Comunicación/)).toHaveAttribute("aria-pressed", "true");
    cleanup();
    history.replaceState(null, "", "/?ejemplo=nova-store&lente=%3Cscript%3E");
    renderApp();
    await openMap();
    await level("Nivel 1 · Sistema");
    expect(lensButton(/^Todo/)).toHaveAttribute("aria-pressed", "true");
    expect(location.search).toBe("?ejemplo=nova-store&pantalla=mapa");
  });

  it("el panel solo muestra los hallazgos de la lente (W5)", async () => {
    await openNovaStore();
    await enter("nova");
    await level("Nivel 2 · Contenedores");
    await select("redis");
    await panelTitle("Redis");
    fireEvent.click(lensButton(/^Datos/));
    expect(await panel().findByText("Hallazgos de datos")).toBeInTheDocument();
    expect(panel().queryByText("Seguridad")).toBeNull();
    fireEvent.click(lensButton(/^Despliegue/));
    expect(
      await panel().findByText("Sin hallazgos de despliegue en este nodo."),
    ).toBeInTheDocument();
  });

  it("marca las lentes sin datos en el grafo", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /Infra Map/ }));
    await openMap();
    await level("Nivel 1 · Sistema");
    expect(lensButton(/^Seguridad/)).not.toHaveTextContent("sin datos");
    expect(lensButton(/^Comunicación/)).toHaveTextContent("(sin datos)");
  });
});

// ---------------------------------------------------------------------------
// Tarea 6B.1: informe en lenguaje simple (ADR-047)
// ---------------------------------------------------------------------------

/** Nova Store con un solo hallazgo, sobre `redis`. */
function withFinding(finding: Record<string, unknown>): File {
  const graph = JSON.parse(example) as Record<string, unknown>;
  graph.findings = [{ nodeId: "redis", lens: "security", ...finding }];
  return asFile(JSON.stringify(graph));
}

const reportStatus = () => screen.findByRole("region", { name: "Estado del proyecto" });

describe("informe (tarea 6B.1)", () => {
  it("se abre primero, con el semáforo en texto y el primer problema desplegado", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Ver un proyecto de ejemplo" }));
    expect(within(await reportStatus()).getByRole("heading")).toHaveTextContent(
      /^Encontramos \d+ problemas$/,
    );
    const list = within(screen.getByRole("region", { name: "Qué arreglar" }));
    const open = list.getAllByRole("group").map((item) => item.hasAttribute("open"));
    expect(open[0]).toBe(true);
    expect(open.slice(1)).not.toContain(true);
    await waitFor(() => expect(location.search).toBe("?ejemplo=nova-store"));
  });

  it("lleva del problema al nodo en el mapa y 'atrás' vuelve al informe", async () => {
    renderApp();
    chooseFile(
      withFinding({ severity: "error", ruleId: "security/jwt-hardcoded-secret", message: "Clave" }),
    );
    expect(within(await reportStatus()).getByRole("heading")).toHaveTextContent(
      "Encontramos 1 problema",
    );
    expect(screen.getByText("Cómo se arregla")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ver en el mapa/ }));
    await level("Nivel 2 · Contenedores");
    expect(await screen.findByTestId("node-redis")).toBeInTheDocument();
    expect(await screen.findByText("Clave")).toBeInTheDocument();
    await goBack();
    expect(await reportStatus()).toBeInTheDocument();
  });

  it("copia el problema para quien programa y, si el navegador no deja, lo enseña", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderApp();
    chooseFile(withFinding({ severity: "warn", ruleId: "otra/regla", message: "Un aviso" }));
    const copy = await screen.findByRole("button", { name: /^Copiar para quien programa/ });
    fireEvent.click(copy);
    expect(await screen.findByText(/^Copiado/)).toBeInTheDocument();
    expect(writeText.mock.calls[0]?.[0]).toContain("Hay que arreglar: Un aviso");
    await vi.advanceTimersByTimeAsync(5000);
    await waitFor(() => expect(screen.queryByText(/^Copiado/)).toBeNull());
    writeText.mockRejectedValue(new Error("sin permiso"));
    fireEvent.click(copy);
    expect(await screen.findByText(/Hay que arreglar: Un aviso/)).toBeInTheDocument();
  });

  it("pinta como texto el mensaje de una regla sin ficha (ADR-009)", async () => {
    const { container } = renderApp();
    const message = '<img src=x onerror="alert(1)">';
    chooseFile(withFinding({ severity: "warn", ruleId: "otra/regla", message }));
    await reportStatus();
    expect(screen.getAllByText(message).length).toBeGreaterThan(0);
    expect(screen.getByText(/Aún no tenemos una explicación sencilla/)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("sin problemas ni cobertura no promete nada", async () => {
    renderApp();
    chooseFile(withFinding({ severity: "ok", message: "Todo bien" }));
    expect(within(await reportStatus()).getByRole("heading")).toHaveTextContent(
      "Sin avisos, pero no sabemos qué se revisó",
    );
    expect(screen.getByRole("region", { name: "Código sin analizar" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Qué busca Infra Map" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Qué no se revisó" })).toHaveTextContent(
      /Dependencias.*Inyección SQL.*Permisos.*Lógica de negocio.*no incluye todo/,
    );
  });

  it("Esc no cambia la vista del mapa desde el informe", async () => {
    history.replaceState(null, "", "/?ejemplo=nova-store&vista=nova");
    renderApp();
    await level("Nivel 2 · Contenedores");
    fireEvent.click(screen.getByRole("button", { name: "Informe" }));
    await reportStatus();
    // La pestaña anterior se desmonta: el foco pasa a la nueva, no se pierde.
    expect(screen.getByRole("button", { name: "Informe" })).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await openMap();
    expect(await level("Nivel 2 · Contenedores")).toBeInTheDocument();
  });
});
