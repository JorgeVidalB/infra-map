import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import type { Graph, Node } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildComparison, MAX_COMPARED } from "./comparison.ts";

const node = (id: string, more: Partial<Node> = {}): Node => ({
  id,
  level: 2,
  kind: "backend",
  name: id,
  parentId: "app",
  ...more,
});
const SYSTEM: Node = { id: "app", level: 1, kind: "system", name: "Demo" };

function graph(nodes: Node[], more: Partial<Graph> = {}): Graph {
  return {
    schemaVersion: "0.6.0",
    project: { id: "demo", name: "Demo" },
    analysis: {
      generatedAt: "2026-12-27T00:00:00Z",
      generator: { name: "infra-map", version: "0.0.0+a" },
      sources: [{ name: "demo" }],
    },
    nodes: [SYSTEM, ...nodes],
    edges: [],
    findings: [],
    ...more,
  };
}

describe("comparación lista para pintar (ADR-066)", () => {
  it("con una pieza nueva entera, lo de dentro se cuenta y no se repite", () => {
    const { added, counts } = buildComparison(
      graph([]),
      graph([
        node("api"),
        node("orders", { level: 3, parentId: "api" }),
        node("GET /", { level: 4, parentId: "orders" }),
      ]),
    );
    expect(added).toMatchObject({ total: 1, items: [{ name: "api", inside: 2, viewId: "app" }] });
    expect(added.items[0]?.parent).toBeUndefined();
    expect(counts.nodesAdded).toBe(3);
  });

  it("dice que puede ser la misma si cambió de carpeta, salvo que haya dudas", () => {
    const twin = { name: "Tienda" };
    const one = buildComparison(graph([node("a", twin)]), graph([node("b", twin)]));
    expect([one.added.items[0]?.maybeMoved, one.removed.items[0]?.maybeMoved]).toEqual([
      true,
      true,
    ]);
    const two = buildComparison(
      graph([node("a", twin)]),
      graph([node("b", twin), node("c", twin)]),
    );
    expect(two.added.items.map(({ maybeMoved }) => maybeMoved)).toEqual([false, false]);
  });

  it("explica qué cambió en una pieza", () => {
    const { changed } = buildComparison(
      graph([node("web", { tech: [{ name: "React", version: "18" }, { name: "Jest" }] })]),
      graph([
        node("api"),
        node("web", {
          name: "Tienda",
          kind: "frontend",
          parentId: "api",
          tech: [{ name: "React", version: "19" }, { name: "Vite" }],
        }),
      ]),
    );
    expect(changed.items[0]?.details).toEqual([
      "Antes se llamaba web",
      "Pasa de Backend a Frontend",
      "Antes estaba en el primer nivel; ahora, en api",
      "React pasa de 18 a 19",
      "Ya no usa Jest",
      "Ahora usa Vite",
    ]);
  });

  it("da la luz de cada mapa, si está entero y si se hicieron con las mismas reglas", () => {
    const after = graph([], { coverage: { complete: true, languages: [], gaps: [] } });
    after.analysis.generator.version = "0.0.0+b";
    after.analysis.rules = ALERT_RULE_IDS.map(ruleMark);
    const data = buildComparison(graph([]), after);
    expect(data).toMatchObject({
      before: { complete: false, report: { light: "gray" } },
      after: { complete: true, report: { light: "green" } },
      sameAnalyzer: false,
    });
  });

  it("recorta las listas y conserva los totales", () => {
    const many = Array.from({ length: MAX_COMPARED + 5 }, (_, i) => node(`n${i}`));
    const { added } = buildComparison(graph([]), graph(many));
    expect(added.items).toHaveLength(MAX_COMPARED);
    expect(added.total).toBe(MAX_COMPARED + 5);
  });

  it("un problema sale con su ficha y dónde está", () => {
    const finding = {
      nodeId: "api",
      lens: "security",
      severity: "warn",
      message: "crudo",
      ruleId: "security/cookie-without-secure",
      location: { repo: "demo", path: "a.ts", line: 3 },
    } as const;
    const { lostProblems } = buildComparison(
      graph([node("api")], { findings: [finding] }),
      graph([node("api")]),
    );
    expect(lostProblems.items).toMatchObject([{ piece: "api", path: "a.ts", level: "important" }]);
    expect(lostProblems.items[0]?.title).not.toBe("crudo");
  });
});
