import { assertGraph, type Graph } from "@infra-map/graph-schema";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { buildSidebar, MAX_STACK } from "./sidebar.ts";

const nova = assertGraph(JSON.parse(example));

/** Grafo mínimo con los nodos dados (no pasa por el validador: solo se prueba la agregación). */
function graphWith(nodes: Graph["nodes"], sources: Graph["analysis"]["sources"]): Graph {
  return { ...nova, analysis: { ...nova.analysis, sources }, nodes, edges: [], findings: [] };
}

describe("buildSidebar: repositorios (B2)", () => {
  it("lista los repos de analysis.sources en su orden, con sus nodos", () => {
    const { repos } = buildSidebar(nova);
    expect(repos.map((repo) => repo.name)).toEqual(
      nova.analysis.sources.map((source) => source.name),
    );
    for (const repo of repos) {
      const located = nova.nodes.filter((node) => node.location?.repo === repo.name).length;
      expect(repo.nodeCount).toBe(located);
    }
  });

  it("acorta el commit a 7 caracteres y no inventa campos ausentes", () => {
    const graph = graphWith(
      [],
      [
        { name: "a", url: "https://example.com/a", ref: "main", commit: "a1c9f3e0123456789" },
        { name: "b" },
      ],
    );
    expect(buildSidebar(graph).repos).toEqual([
      { name: "a", url: "https://example.com/a", ref: "main", commit: "a1c9f3e", nodeCount: 0 },
      { name: "b", nodeCount: 0 },
    ]);
  });
});

const node = (id: string, tech: { name: string; version?: string }[]) =>
  ({ id, name: id, kind: "module", level: 1, tech }) as Graph["nodes"][number];

describe("buildSidebar: stack (B3)", () => {
  it("agrupa sin distinguir mayúsculas y cuenta nodos, no apariciones", () => {
    const graph = graphWith(
      [
        node("x", [{ name: "React" }, { name: "react" }]),
        node("y", [{ name: "REACT" }, { name: "Vite" }]),
      ],
      [{ name: "r" }],
    );
    expect(buildSidebar(graph).stack).toEqual([
      { name: "React", nodeCount: 2 },
      { name: "Vite", nodeCount: 1 },
    ]);
  });

  it("da la versión solo si todos los nodos coinciden", () => {
    const graph = graphWith(
      [
        node("x", [
          { name: "React", version: "18" },
          { name: "Vite", version: "5" },
        ]),
        node("y", [
          { name: "React", version: "19" },
          { name: "Vite", version: "5" },
        ]),
        node("z", [{ name: "Django", version: "5" }, { name: "Django" }]),
      ],
      [{ name: "r" }],
    );
    expect(buildSidebar(graph).stack).toEqual([
      { name: "React", nodeCount: 2 },
      { name: "Vite", version: "5", nodeCount: 2 },
      { name: "Django", nodeCount: 1 },
    ]);
  });

  it("ordena por uso y luego por nombre", () => {
    const graph = graphWith(
      [node("x", [{ name: "b" }, { name: "a" }, { name: "c" }]), node("y", [{ name: "c" }])],
      [{ name: "r" }],
    );
    expect(buildSidebar(graph).stack.map((entry) => entry.name)).toEqual(["c", "a", "b"]);
  });

  it(`envía como mucho ${MAX_STACK} tecnologías y cuenta las omitidas`, () => {
    const total = MAX_STACK + 7;
    const nodes = Array.from({ length: Math.ceil(total / 100) }, (_, i) =>
      node(
        `n${i}`,
        Array.from({ length: Math.min(100, total - i * 100) }, (__, j) => ({
          name: `t${i * 100 + j}`,
        })),
      ),
    );
    const { stack, stackOmitted } = buildSidebar(graphWith(nodes, [{ name: "r" }]));
    expect(stack).toHaveLength(MAX_STACK);
    expect(stackOmitted).toBe(7);
  });

  it("el ejemplo tiene stack", () => {
    const { stack, stackOmitted } = buildSidebar(nova);
    expect(stack.length).toBeGreaterThan(0);
    expect(stackOmitted).toBe(0);
  });
});
