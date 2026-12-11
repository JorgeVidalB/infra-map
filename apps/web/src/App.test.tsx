import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

describe("App (tareas 4.1 y 4.2)", () => {
  it("muestra el nombre del producto y la pantalla de carga", () => {
    renderApp();
    expect(screen.getByRole("heading", { name: "Infra Map" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Abre un graph.json" })).toBeInTheDocument();
  });

  it("carga un archivo elegido y pinta el nivel 1 en el lienzo", async () => {
    const { container } = renderApp();
    chooseFile(asFile(example));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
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
    const system = await screen.findByRole("button", { name: /infra-map.*Entrar/ });
    fireEvent.click(system);
    expect(await screen.findByText("Analizador (CLI)")).toBeInTheDocument();
    expect(screen.getByText("Nivel 2 · Contenedores")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "← Subir un nivel" }));
    expect(await screen.findByText("Nivel 1 · Sistema")).toBeInTheDocument();
    expect(screen.queryByText("Analizador (CLI)")).toBeNull();
  });

  it("en la 4.2 no se entra más allá del nivel 2, ni en un nodo ref", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /Nova Store/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Nova Store.*Entrar/ }));
    const web = await screen.findByTestId("node-web");
    // Tienda web tiene hijos (nivel 3), pero en la 4.2 no es un botón.
    expect(within(web).queryByRole("button")).toBeNull();
    const stripe = screen.getByTestId("node-stripe");
    expect(stripe).toHaveClass("im-node-ref");
    expect(within(stripe).queryByRole("button")).toBeNull();
  });

  it("abre los ejemplos y permite abrir otro", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: /Infra Map/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "infra-map" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir otro" }));
    fireEvent.click(screen.getByRole("button", { name: /Nova Store/ }));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
  });

  it("muestra los errores con su ruta y permite volver", async () => {
    renderApp();
    chooseFile(asFile('{"schemaVersion": "0.2.0", "nodes": []}', "roto.json"));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("roto.json no es un graph.json válido")).toBeInTheDocument();
    expect(within(alert).getAllByText("/").length).toBeGreaterThan(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Probar con otro archivo" }));
    expect(screen.getByRole("heading", { name: "Abre un graph.json" })).toBeInTheDocument();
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
    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});
