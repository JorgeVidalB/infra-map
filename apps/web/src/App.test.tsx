import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

const asFile = (text: string, name = "graph.json") =>
  new File([text], name, { type: "application/json" });

/** Nova Store con un nodo cuyo texto intenta inyectar HTML. */
function hostileGraph(): string {
  const graph = JSON.parse(example) as { nodes: { name: string; description?: string }[] };
  const node = graph.nodes[1];
  if (!node) throw new Error("el ejemplo no tiene nodos");
  node.name = '<img src=x onerror="alert(1)">';
  node.description = "<script>alert(1)</script>";
  return JSON.stringify(graph);
}

function chooseFile(file: File) {
  const input = screen.getByLabelText<HTMLInputElement>("Elegir archivo");
  fireEvent.change(input, { target: { files: [file] } });
}

describe("App (tarea 4.1)", () => {
  it("muestra el nombre del producto y la pantalla de carga", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "Infra Map" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Abre un graph.json" })).toBeInTheDocument();
  });

  it("carga un archivo elegido y muestra el resumen", async () => {
    render(<App />);
    chooseFile(asFile(example));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Nivel 1 · Sistema/ })).toBeInTheDocument();
  });

  it("carga un archivo soltado en la zona de arrastre", async () => {
    render(<App />);
    fireEvent.drop(screen.getByTestId("drop-zone"), {
      dataTransfer: { files: [asFile(example)] },
    });
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
  });

  it("abre los ejemplos incluidos", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Infra Map/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "infra-map" })).toBeInTheDocument();
    expect(screen.getByText("Analizador (CLI)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir otro" }));
    fireEvent.click(screen.getByRole("button", { name: /Nova Store/ }));
    expect(await screen.findByRole("heading", { name: "Nova Store" })).toBeInTheDocument();
  });

  it("muestra los errores con su ruta y permite volver", async () => {
    render(<App />);
    chooseFile(asFile('{"schemaVersion": "0.2.0", "nodes": []}', "roto.json"));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("roto.json no es un graph.json válido")).toBeInTheDocument();
    expect(within(alert).getAllByText("/").length).toBeGreaterThan(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Probar con otro archivo" }));
    expect(screen.getByRole("heading", { name: "Abre un graph.json" })).toBeInTheDocument();
  });

  it("no cita el contenido de un archivo que no es JSON", async () => {
    render(<App />);
    chooseFile(asFile("CONTENIDO-PRIVADO {", "malo.json"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("CONTENIDO-PRIVADO");
  });

  it("pinta el texto del grafo como texto, nunca como HTML (ADR-009)", async () => {
    const { container } = render(<App />);
    chooseFile(asFile(hostileGraph()));
    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });
});
