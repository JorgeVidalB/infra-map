import { describe, expect, it } from "vitest";
import { compareGraphs, countChanges, sameAnalyzer } from "./compare.ts";
import type { Edge, Finding, Node } from "./schema.ts";

const node = (id: string, more: Partial<Node> = {}): Node => ({
  id,
  level: 2,
  kind: "backend",
  name: id,
  ...more,
});
const edge = (from: string, to: string, more: Partial<Edge> = {}): Edge => ({
  from,
  to,
  kind: "https",
  ...more,
});
const finding = (more: Partial<Finding> = {}): Finding => ({
  nodeId: "api",
  lens: "security",
  severity: "warn",
  message: "x",
  ruleId: "security/env-file",
  location: { repo: "demo", path: "a.ts", line: 1 },
  ...more,
});
const graph = (nodes: Node[] = [], edges: Edge[] = [], findings: Finding[] = []) => ({
  nodes,
  edges,
  findings,
});

describe("comparar dos mapas (ADR-066)", () => {
  it("dice qué piezas aparecen, desaparecen y cambian", () => {
    const { nodes } = compareGraphs(
      graph([node("api"), node("old"), node("web", { tech: [{ name: "React", version: "18" }] })]),
      graph([
        node("api", { name: "API", kind: "module", parentId: "web" }),
        node("new"),
        node("web", { tech: [{ name: "React", version: "19" }, { name: "Vite" }] }),
      ]),
    );
    expect(nodes.added.map(({ id }) => id)).toEqual(["new"]);
    expect(nodes.removed.map(({ id }) => id)).toEqual(["old"]);
    expect(nodes.changed).toMatchObject([
      { after: { id: "api" }, renamed: true, retyped: true, moved: true, tech: [] },
      {
        after: { id: "web" },
        renamed: false,
        tech: [
          { name: "React", from: "18", to: "19", kind: "version" },
          { name: "Vite", kind: "added" },
        ],
      },
    ]);
  });

  it("no cuenta la línea, la actividad, la descripción ni la etiqueta de una conexión", () => {
    const before = graph(
      [node("api", { location: { repo: "demo", path: "a.ts", line: 1 }, description: "a" })],
      [edge("api", "db", { label: "a" })],
      [finding()],
    );
    const after = graph(
      [
        node("api", {
          location: { repo: "demo", path: "a.ts", line: 9 },
          description: "b",
          activity: { windowDays: 7, changes: 3 },
        }),
      ],
      [edge("api", "db", { label: "b" })],
      [finding({ location: { repo: "demo", path: "a.ts", line: 9 }, message: "y" })],
    );
    expect(Object.values(countChanges(compareGraphs(before, after)))).toEqual([
      0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("distingue las conexiones por origen, destino y tipo", () => {
    const { edges } = compareGraphs(
      graph([], [edge("a", "b"), edge("b", "a")]),
      graph([], [edge("a", "b"), edge("a", "b", { kind: "sql" })]),
    );
    expect(edges).toEqual({
      added: [edge("a", "b", { kind: "sql" })],
      removed: [edge("b", "a")],
    });
  });

  it("cuenta cuántas veces está un problema en el mismo archivo, y no lo que no avisa", () => {
    const other = { location: { repo: "demo", path: "b.ts" } };
    const { problems } = compareGraphs(
      graph([], [], [finding(), finding(), finding(other)]),
      graph([], [], [finding(), finding({ ruleId: "x/y" }), finding({ severity: "ok" })]),
    );
    expect(problems.added).toMatchObject([{ finding: { ruleId: "x/y" }, count: 1 }]);
    expect(problems.removed).toMatchObject([
      { finding: { location: { path: "a.ts" } }, count: 1 },
      { finding: other, count: 1 },
    ]);
    expect(problems.removed[0]?.level).toBe("important");
  });

  it("solo sabe si es el mismo analizador si los dos llevan su huella", () => {
    expect(sameAnalyzer("0.0.0+a", "0.0.0+a")).toBe(true);
    expect(sameAnalyzer("0.0.0+a", "0.0.0+b")).toBe(false);
    expect(sameAnalyzer("0.0.0", "0.0.0")).toBeUndefined();
    expect(sameAnalyzer(undefined, "0.0.0+b")).toBeUndefined();
  });
});
