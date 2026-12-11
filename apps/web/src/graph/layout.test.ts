import { assertGraph, type Graph } from "@infra-map/graph-schema";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import infraMap from "../examples/infra-map.graph.json?raw";
import { describe, expect, it } from "vitest";
import { CANVAS, layoutView, nodeSize, type PlacedNode } from "./layout.ts";
import { buildView, indexGraph, ROOT_VIEW } from "./views.ts";

const nova = assertGraph(JSON.parse(example));

function overlaps(a: PlacedNode, b: PlacedNode): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function laidOut(graph: Graph, viewId: string) {
  const view = buildView(indexGraph(graph), viewId);
  if (!view) throw new Error(`sin vista ${viewId}`);
  return layoutView(view, graph);
}

describe("layoutView", () => {
  it("usa las posiciones del grafo si cubren la vista (centro en % del lienzo)", async () => {
    const view = await laidOut(nova, ROOT_VIEW);
    expect(view.source).toBe("graph");
    const system = view.nodes.find((node) => node.id === "nova");
    const position = nova.layout?.root?.nova;
    if (!system || !position) throw new Error("falta nova en el ejemplo");
    expect(system.x + system.width / 2).toBeCloseTo((position.x / 100) * CANVAS.width);
    expect(system.y + system.height / 2).toBeCloseTo((position.y / 100) * CANVAS.height);
    expect(system).toMatchObject(nodeSize({ kind: "system" }));
  });

  it("si falta un nodo en las posiciones, ELK coloca la vista entera", async () => {
    const partial = structuredClone(nova);
    delete partial.layout?.root?.stripe;
    const view = await laidOut(partial, ROOT_VIEW);
    expect(view.source).toBe("elk");
    expect(view.nodes).toHaveLength(5);
  });

  it("con ELK, todos los nodos tienen posición y ninguno se solapa", async () => {
    const graph = structuredClone(nova);
    delete graph.layout;
    const views = await Promise.all(
      [ROOT_VIEW, "nova", "api"].map((viewId) => laidOut(graph, viewId)),
    );
    for (const view of views) {
      expect(view.source).toBe("elk");
      for (const [i, a] of view.nodes.entries()) {
        expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
        for (const b of view.nodes.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
      }
    }
  });

  it("coloca el grafo de este repo (sin layout) con ELK", async () => {
    const graph = assertGraph(JSON.parse(infraMap));
    const view = await laidOut(graph, "system");
    expect(view.source).toBe("elk");
    expect(view.nodes.length).toBeGreaterThan(1);
  });
});
