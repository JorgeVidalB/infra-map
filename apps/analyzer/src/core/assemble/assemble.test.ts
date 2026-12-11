import { validateGraph } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import type { DetectorResult } from "../detect/types.ts";
import { Diagnostics } from "../diagnostics.ts";
import { ROOT_ID } from "../ids.ts";
import { assemble, clamp, type DetectorOutput } from "./assemble.ts";

const loc = (path: string) => ({ repo: "demo", path });

function run(outputs: DetectorOutput[]) {
  const diagnostics = new Diagnostics();
  const graph = assemble({
    project: { id: "demo", name: "Demo" },
    source: { name: "demo" },
    generatedAt: new Date("2026-12-04T12:00:00Z"),
    generator: { name: "infra-map", version: "0.0.0" },
    outputs,
    diagnostics,
  });
  expect(validateGraph(graph).ok).toBe(true);
  return { graph, warnings: diagnostics.list() };
}

const out = (detector: string, result: DetectorResult, priority = 0): DetectorOutput => ({
  detector,
  priority,
  result,
});

/** El nodo `app` tras ensamblar. */
const appNode = (outputs: DetectorOutput[]) => run(outputs).graph.nodes.find((n) => n.id === "app");

describe("assemble", () => {
  it("sin detectores produce solo el nodo sistema", () => {
    const { graph } = run([]);
    expect(graph.nodes).toEqual([{ id: ROOT_ID, level: 1, kind: "system", name: "Demo" }]);
    expect(graph.analysis.sources).toEqual([{ name: "demo" }]);
  });

  it("cuelga del sistema los nodos sin padre y calcula los niveles", () => {
    const { graph } = run([
      out("d", {
        nodes: [
          { id: "fn", parentId: "mod", kind: "endpoint", name: "GET /x" },
          { id: "mod", parentId: "api", kind: "module", name: "orders" },
          { id: "api", kind: "backend", name: "API", location: loc("apps/api/") },
        ],
      }),
    ]);
    expect(graph.nodes.map((n) => [n.id, n.parentId, n.level])).toEqual([
      [ROOT_ID, undefined, 1],
      ["api", ROOT_ID, 2],
      ["mod", "api", 3],
      ["fn", "mod", 4],
    ]);
  });

  it("fusiona nodos con el mismo id: unión de tecnologías y gana la mayor prioridad", () => {
    const alto = out(
      "override",
      { nodes: [{ id: "web", kind: "frontend", name: "Tienda" }] },
      1000,
    );
    const bajo = out("pkg", {
      nodes: [
        {
          id: "web",
          kind: "backend",
          name: "web",
          tech: [{ name: "React", version: "19.0.0" }, { name: "Vite" }],
        },
      ],
    });
    const otro = out("docker", {
      nodes: [{ id: "web", kind: "backend", name: "w", tech: [{ name: "Vite", version: "8" }] }],
    });
    // El orden de entrada no importa: decide la prioridad.
    for (const outputs of [
      [alto, bajo, otro],
      [otro, bajo, alto],
    ]) {
      const web = run(outputs).graph.nodes.find((n) => n.id === "web");
      expect(web).toMatchObject({ kind: "frontend", name: "Tienda" });
      expect(web?.tech).toEqual([
        { name: "React", version: "19.0.0" },
        { name: "Vite", version: "8" },
      ]);
    }
  });

  it("module no pisa un tipo concreto, salvo si lo pone el usuario (ADR-017, G6)", () => {
    const compose = out("compose", { nodes: [{ id: "app", kind: "backend", name: "worker" }] }, 5);
    const pkg = out("pkg", { nodes: [{ id: "app", kind: "module", name: "@demo/worker" }] }, 10);
    // El nombre sí lo pone el de mayor prioridad; el tipo concreto se conserva.
    expect(appNode([compose, pkg])).toMatchObject({ kind: "backend", name: "@demo/worker" });
    // Un tipo concreto sí pisa a module, y entre tipos concretos manda la prioridad.
    const web = out("web", { nodes: [{ id: "app", kind: "frontend", name: "w" }] }, 20);
    expect(appNode([compose, pkg, web])).toMatchObject({ kind: "frontend" });
    const user = out("override", { nodes: [{ id: "app", kind: "module", name: "lib" }] }, 1000);
    expect(appNode([compose, pkg, user])).toMatchObject({ kind: "module", name: "lib" });
  });

  it("el nodo sistema acepta tecnologías pero no cambia de tipo, nombre ni nivel", () => {
    const { graph } = run([
      out("a", {
        nodes: [
          { id: ROOT_ID, parentId: "x", kind: "database", name: "Otro", tech: [{ name: "pnpm" }] },
        ],
      }),
      out("b", {
        nodes: [{ id: ROOT_ID, kind: "system", name: "Otro", tech: [{ name: "Turborepo" }] }],
      }),
    ]);
    expect(graph.nodes[0]).toEqual({
      id: ROOT_ID,
      level: 1,
      kind: "system",
      name: "Demo",
      tech: [{ name: "Turborepo" }, { name: "pnpm" }],
    });
  });

  it("padre inexistente → sistema; más de 4 niveles o ciclo → se descarta con sus aristas", () => {
    const { graph, warnings } = run([
      out("d", {
        nodes: [
          { id: "huerfano", parentId: "no-existe", kind: "module", name: "h" },
          { id: "l2", kind: "backend", name: "2" },
          { id: "l3", parentId: "l2", kind: "module", name: "3" },
          { id: "l4", parentId: "l3", kind: "module", name: "4" },
          { id: "l5", parentId: "l4", kind: "file", name: "5" },
          { id: "c1", parentId: "c2", kind: "module", name: "c1" },
          { id: "c2", parentId: "c1", kind: "module", name: "c2" },
        ],
        edges: [{ from: "l2", to: "l5", kind: "import" }],
        findings: [{ nodeId: "c1", lens: "data", severity: "warn", message: "x" }],
      }),
    ]);
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "huerfano", "l2", "l3", "l4"]);
    expect(graph.nodes.find((n) => n.id === "huerfano")?.parentId).toBe(ROOT_ID);
    expect(graph.edges).toEqual([]);
    expect(graph.findings).toEqual([]);
    expect(warnings.map((w) => w.code)).toEqual([
      "invalid-node",
      "invalid-node",
      "invalid-node",
      "invalid-node",
      "invalid-edge",
      "invalid-finding",
    ]);
  });

  it("descarta ids no válidos", () => {
    const { graph, warnings } = run([
      out("d", {
        nodes: [
          { id: "-malo", kind: "module", name: "x" },
          { id: "a b", kind: "module", name: "y" },
        ],
      }),
    ]);
    expect(graph.nodes).toHaveLength(1);
    expect(warnings).toHaveLength(2);
  });

  it("quita aristas repetidas, bucles y aristas a nodos inexistentes", () => {
    const nodes = [
      { id: "a", kind: "frontend", name: "a" },
      { id: "b", kind: "backend", name: "b" },
    ] as const;
    const { graph } = run([
      out("d1", {
        nodes: [...nodes],
        edges: [
          { from: "a", to: "b", kind: "https" },
          { from: "a", to: "a", kind: "https" },
          { from: "a", to: "zzz", kind: "https" },
        ],
      }),
      out("d2", { edges: [{ from: "a", to: "b", kind: "https", label: "REST" }] }, 5),
    ]);
    expect(graph.edges).toEqual([{ from: "a", to: "b", kind: "https", label: "REST" }]);
  });

  it("quita hallazgos repetidos y los ordena de forma estable", () => {
    const finding = { nodeId: ROOT_ID, lens: "security", severity: "warn", message: "m" } as const;
    const { graph } = run([
      out("d", { findings: [{ ...finding, ruleId: "b" }, finding, { ...finding, ruleId: "b" }] }),
    ]);
    expect(graph.findings.map((f) => f.ruleId)).toEqual([undefined, "b"]);
  });

  it("recorta textos largos y quita valores fuera del contrato (entrada no confiable)", () => {
    const { graph } = run([
      out("d", {
        nodes: [
          {
            id: "x",
            kind: "module",
            name: "n".repeat(500),
            description: "  ",
            url: "javascript:alert(1)",
            tech: [{ name: "lib", version: "v".repeat(80) }, { name: "   " }],
            location: { repo: "demo", path: "p".repeat(2000), line: 0 },
          },
        ],
        findings: [{ nodeId: "x", lens: "security", severity: "ok", message: "m".repeat(5000) }],
      }),
    ]);
    const x = graph.nodes.find((n) => n.id === "x")!;
    expect(x.name).toHaveLength(200);
    expect(x.description).toBeUndefined();
    expect(x.url).toBeUndefined();
    expect(x.tech).toEqual([{ name: "lib" }]);
    expect(x.location).toEqual({ repo: "demo", path: `${"p".repeat(999)}…` });
    expect(graph.findings[0]?.message).toHaveLength(2000);
  });
});

describe("clamp", () => {
  it("no parte emojis al recortar", () => {
    const text = "😀".repeat(10);
    const result = clamp(text, 6);
    expect(result).toBe("😀😀…");
    expect(result.length).toBeLessThanOrEqual(6);
  });
});
