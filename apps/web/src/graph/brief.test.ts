import { describe, expect, it } from "vitest";
import { brief } from "./brief.ts";

const web = { id: "web", name: "Web", parentId: undefined, path: "Tienda › Web" };
const MAP = { items: [{ ...web, place: "apps/web" }], repos: ["https://github.com/nova/tienda"] };

describe("el encargo para quien programa (ADR-064)", () => {
  it("lleva el pedido marcado como cita, las piezas y el problema del informe", () => {
    const task = {
      title: "Arreglar\nel formulario",
      detail: "Desde ayer\nno llega\u202E",
      priority: "high" as const,
      pull: {
        number: 4,
        state: "open" as const,
        url: "https://github.com/nova/tienda/pull/4",
        checkedAt: new Date(0),
      },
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
    expect(brief(task, MAP, problem).split("\n")).toEqual([
      "Tarea: Arreglar el formulario",
      "Prioridad: alta",
      "Repositorio: https://github.com/nova/tienda",
      "Cambio nº 4 (pendiente de aceptar): https://github.com/nova/tienda/pull/4",
      "",
      "Mensaje o detalles:",
      "> Desde ayer",
      "> no llega",
      "",
      "Piezas afectadas:",
      "- Tienda › Web, en apps/web",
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
    const task = {
      title: "Logo",
      detail: "",
      pieces: [],
      priority: "low" as const,
      pull: undefined,
    };
    expect(brief(task, { items: [], repos: [] }, undefined)).toBe("Tarea: Logo\nPrioridad: baja");
  });
});
