import type { Node } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildOverview, OVERVIEW_MAX } from "./overview.ts";

const node = (name: string, kind: Node["kind"], level: Node["level"] = 2): Node => ({
  id: name.toLowerCase(),
  name,
  kind,
  level,
});
const NONE = { names: [], total: 0 };

describe("qué es un proyecto (ADR-069)", () => {
  it("separa las piezas principales y deja fuera el detalle", () => {
    const nodes = [
      node("Tienda", "system", 1),
      node("Web", "frontend"),
      node("API", "backend"),
      node("Pagos", "backend", 3),
      node("Postgres", "database"),
      node("pedidos", "table", 3),
      node("Stripe", "external", 1),
      node("AWS", "cloud", 1),
    ];
    expect(buildOverview({ nodes })).toStrictEqual({
      frontend: { names: ["Web"], total: 1 },
      backend: { names: ["API"], total: 1 },
      databases: { names: ["Postgres"], total: 1 },
      tableCount: 1,
      cloud: { names: ["AWS"], total: 1 },
      services: { names: ["Stripe"], total: 1 },
    });
  });

  it("encuentra la base de datos aunque el mapa no la dibuje (ADR-070)", () => {
    const api = { ...node("API", "backend"), tech: [{ name: "Postgres" }] };
    expect(buildOverview({ nodes: [api] }).databases).toStrictEqual({
      names: ["Postgres"],
      total: 1,
    });
    expect(buildOverview({ nodes: [node("pedidos", "table", 3)] })).toMatchObject({
      databases: NONE,
      tableCount: 1,
    });
  });

  it("solo envía unos pocos nombres, pero cuenta todos", () => {
    const nodes = Array.from({ length: OVERVIEW_MAX + 3 }, (_, i) => node(`App ${i}`, "frontend"));
    const { frontend } = buildOverview({ nodes });
    expect(frontend.names).toHaveLength(OVERVIEW_MAX);
    expect(frontend.total).toBe(OVERVIEW_MAX + 3);
  });
});
