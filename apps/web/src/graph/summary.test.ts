import { assertGraph, NODE_KINDS } from "@infra-map/graph-schema";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { safeUrl } from "./safe-url.ts";
import { summarize } from "./summary.ts";

const graph = assertGraph(JSON.parse(example));

describe("summarize", () => {
  it("cuenta nodos, aristas y hallazgos del ejemplo", () => {
    const summary = summarize(graph);
    expect(summary.nodeCount).toBe(graph.nodes.length);
    expect(summary.edgeCount).toBe(graph.edges.length);
    expect(summary.findingCount).toBe(graph.findings.length);
    expect(summary.byKind.reduce((total, k) => total + k.count, 0)).toBe(graph.nodes.length);
  });

  it("solo lista los tipos presentes, en el orden del contrato", () => {
    const { byKind } = summarize(graph);
    const present = new Set(graph.nodes.map((n) => n.kind));
    expect(byKind.map((k) => k.kind)).toEqual(NODE_KINDS.filter((kind) => present.has(kind)));
    expect(byKind.every((k) => k.count > 0)).toBe(true);
  });
});

describe("safeUrl", () => {
  it("solo acepta http y https", () => {
    expect(safeUrl("https://stripe.com/docs")).toBe("https://stripe.com/docs");
    expect(safeUrl("http://localhost:8080")).toBe("http://localhost:8080/");
    expect(safeUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeUrl("data:text/html,x")).toBeUndefined();
    expect(safeUrl("no es una url")).toBeUndefined();
    expect(safeUrl(undefined)).toBeUndefined();
  });
});
