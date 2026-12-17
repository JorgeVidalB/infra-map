import type { CoverageGap, Graph } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import {
  buildCoverage,
  gapsOf,
  hasCoverageIssues,
  MAX_COVERAGE_GAPS,
  MAX_NODE_GAPS,
} from "./coverage.ts";

function graphWith(coverage?: Graph["coverage"]): Graph {
  return {
    schemaVersion: "0.5.0",
    analysis: {
      generatedAt: "2026-12-17T12:00:00Z",
      generator: { name: "infra-map", version: "0.0.0" },
      sources: [{ name: "r" }],
    },
    project: { id: "p", name: "P" },
    nodes: [{ id: "api", level: 1, kind: "backend", name: "api" }],
    edges: [],
    findings: [],
    ...(coverage === undefined ? {} : { coverage }),
  };
}

function gap(path: string, files: number, nodeId?: string): CoverageGap {
  return {
    repo: "r",
    path,
    reason: "unsupported-language",
    language: "Go",
    files,
    ...(nodeId === undefined ? {} : { nodeId }),
  };
}

describe("buildCoverage", () => {
  it("no inventa nada si el grafo no trae cobertura", () => {
    expect(buildCoverage(graphWith())).toBeUndefined();
    expect(hasCoverageIssues(undefined)).toBe(false);
  });

  it("ordena los huecos de más a menos archivos y quita el repo", () => {
    const coverage = buildCoverage(
      graphWith({ complete: true, languages: [], gaps: [gap("a/", 1), gap("b/", 5, "api")] }),
    );
    expect(coverage?.gaps).toEqual([
      { path: "b/", reason: "unsupported-language", language: "Go", files: 5, nodeId: "api" },
      { path: "a/", reason: "unsupported-language", language: "Go", files: 1 },
    ]);
    expect(coverage?.gapCount).toBe(2);
    expect(hasCoverageIssues(coverage)).toBe(true);
  });

  it("recorta los huecos que envía al hilo principal", () => {
    const gaps = Array.from({ length: MAX_COVERAGE_GAPS + 5 }, (_, i) => gap(`d${i}/`, 1));
    const coverage = buildCoverage(graphWith({ complete: true, languages: [], gaps }));
    expect(coverage?.gaps).toHaveLength(MAX_COVERAGE_GAPS);
    expect(coverage?.gapCount).toBe(MAX_COVERAGE_GAPS + 5);
  });

  it("avisa de un análisis parcial aunque no haya huecos", () => {
    const coverage = buildCoverage(graphWith({ complete: false, languages: [], gaps: [] }));
    expect(hasCoverageIssues(coverage)).toBe(true);
  });

  it("no avisa si todo se entendió", () => {
    const coverage = buildCoverage(
      graphWith({
        complete: true,
        languages: [{ name: "Python", files: 3, status: "analyzed" }],
        gaps: [],
      }),
    );
    expect(hasCoverageIssues(coverage)).toBe(false);
  });
});

describe("gapsOf", () => {
  it("da solo los huecos del nodo, con tope", () => {
    const gaps = [
      gap("otro/", 9),
      ...Array.from({ length: MAX_NODE_GAPS + 2 }, (_, i) => gap(`api/${i}/`, 1, "api")),
    ];
    const found = gapsOf(graphWith({ complete: true, languages: [], gaps }), "api");
    expect(found).toHaveLength(MAX_NODE_GAPS);
    expect(found.every((g) => g.nodeId === "api")).toBe(true);
  });
});
