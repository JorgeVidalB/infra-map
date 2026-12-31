import type { Node } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildOverview, OVERVIEW_MAX } from "./overview.ts";

const node = (name: string, kind: Node["kind"], level: Node["level"] = 2): Node => ({
  id: name.toLowerCase(),
  name,
  kind,
  level,
});

describe("qué es un proyecto (ADR-069)", () => {
  it("agrupa las piezas principales y deja fuera el detalle", () => {
    const nodes = [
      node("Tienda", "system", 1),
      node("Web", "frontend"),
      node("API", "backend"),
      node("Pagos", "backend", 3),
      node("Postgres", "database"),
      node("Stripe", "external", 1),
      node("S3", "cloud"),
    ];
    expect(buildOverview({ nodes })).toStrictEqual({
      apps: { names: ["Web", "API"], total: 2 },
      databases: { names: ["Postgres"], total: 1 },
      services: { names: ["Stripe", "S3"], total: 2 },
    });
  });

  it("solo envía unos pocos nombres, pero cuenta todos", () => {
    const nodes = Array.from({ length: OVERVIEW_MAX + 3 }, (_, i) => node(`App ${i}`, "frontend"));
    const { apps } = buildOverview({ nodes });
    expect(apps.names).toHaveLength(OVERVIEW_MAX);
    expect(apps.total).toBe(OVERVIEW_MAX + 3);
  });
});
