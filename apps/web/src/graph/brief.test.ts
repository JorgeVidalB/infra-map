import { describe, expect, it } from "vitest";
import { brief } from "./brief.ts";

const NODES = [{ id: "web", path: "Tienda › Web" }];

describe("el encargo para quien programa (ADR-064)", () => {
  it("lleva el pedido marcado como cita, las piezas y el problema del informe", () => {
    const task = {
      title: "Arreglar\nel formulario",
      detail: "Desde ayer\nno llega\u202E",
      pieces: [
        { id: "web", name: "web" },
        { id: "vieja", name: "Vieja" },
      ],
    };
    const problem = {
      key: "k",
      level: "urgent" as const,
      lens: "security" as const,
      title: "Clave a la vista",
      places: [{ nodeId: "web", nodeName: "web", viewId: "root", message: "x", path: "a.js" }],
      placeCount: 1,
    };
    expect(brief(task, NODES, problem).split("\n")).toEqual([
      "Tarea: Arreglar el formulario",
      "",
      "Mensaje o detalles:",
      "> Desde ayer",
      "> no llega",
      "",
      "Piezas afectadas:",
      "- Tienda › Web",
      "- Vieja",
      "",
      "Hay que arreglar: Clave a la vista",
      "",
      "Dónde está (1):",
      "- a.js: x",
      "",
      "Aviso del informe de Infra Map.",
    ]);
  });

  it("sin nada más, solo dice qué hay que hacer", () => {
    expect(brief({ title: "Logo", detail: "", pieces: [] }, NODES, undefined)).toBe("Tarea: Logo");
  });
});
