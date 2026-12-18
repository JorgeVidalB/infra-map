import { assertGraph, type Finding, type Graph } from "@infra-map/graph-schema";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { buildDetail, MAX_DETAIL_FINDINGS } from "./detail.ts";
import { indexGraph } from "./views.ts";

const novaStore = () => assertGraph(JSON.parse(example));

describe("buildDetail (tarea 4.4, D3)", () => {
  const index = indexGraph(novaStore());

  it("da la ficha del nodo, sin el id de nodo en los hallazgos", () => {
    const web = buildDetail(index, "web");
    expect(web).toMatchObject({
      id: "web",
      name: "Tienda web",
      kind: "frontend",
      level: 2,
      hasChildren: true,
      location: { repo: "nova-web" },
    });
    expect(web?.tech.map((tech) => tech.name)).toContain("React");
    expect(web?.activity?.changes).toBe(14);
    expect(web?.findings.length).toBe(web?.findingCount);
    expect(web?.findings.every((finding) => !("nodeId" in finding))).toBe(true);
  });

  it("ordena los hallazgos del más grave al más leve y cuenta los de los descendientes", () => {
    const api = buildDetail(index, "api");
    const severities = api?.findings.map((finding) => finding.severity) ?? [];
    const rank = { error: 0, warn: 1, ok: 2, info: 3 } as const;
    expect(severities).toEqual(severities.toSorted((a, b) => rank[a] - rank[b]));
    const nova = buildDetail(index, "nova");
    expect(nova?.findingCount).toBe(0);
    const inside = index.graph.findings.filter((finding) => isInside(index.graph, finding, "nova"));
    expect(nova?.innerFindingCount).toBe(inside.length);
    expect(inside.length).toBeGreaterThan(0);
    expect(nova?.status).toBe("error");
  });

  it("no hay ficha de un nodo que no existe", () => {
    expect(buildDetail(index, "no-existe")).toBeUndefined();
  });

  it(`envía como mucho ${MAX_DETAIL_FINDINGS} hallazgos y cuenta todos`, () => {
    const graph = novaStore();
    const many: Finding[] = Array.from({ length: 250 }, (_, i) => ({
      nodeId: "redis",
      lens: "security",
      severity: i === 249 ? "error" : "ok",
      message: `hallazgo ${i}`,
    }));
    graph.findings.push(...many);
    const redis = buildDetail(indexGraph(graph), "redis");
    expect(redis?.findings).toHaveLength(MAX_DETAIL_FINDINGS);
    expect(redis?.findingCount).toBe(252);
    // El más grave va primero aunque esté al final del grafo.
    expect(redis?.findings[0]?.message).toBe("hallazgo 249");
  });

  it("con una lente, solo sus hallazgos, también en los recuentos (tarea 5.4, W5)", () => {
    const all = buildDetail(index, "api");
    const data = buildDetail(index, "api", "data");
    expect(data?.findings.map((finding) => finding.lens)).toEqual(["data", "data"]);
    expect(data?.findingCount).toBe(2);
    expect(data?.findingCount).toBeLessThan(all?.findingCount ?? 0);
    // `order` sigue siendo la posición en el grafo: identifica el mismo hallazgo con y sin lente.
    const orders = new Set(all?.findings.map((finding) => finding.order));
    expect(data?.findings.every((finding) => orders.has(finding.order))).toBe(true);
    const nova = buildDetail(index, "nova", "deployment");
    const inside = index.graph.findings.filter(
      (finding) => finding.lens === "deployment" && isInside(index.graph, finding, "nova"),
    );
    expect(nova?.innerFindingCount).toBe(inside.length);
    expect(buildDetail(index, "redis", "deployment")?.findings).toEqual([]);
    // El estado también es el de la lente (W4): nova falla por despliegue, no por comunicación.
    expect(buildDetail(index, "nova")?.status).toBe("error");
    expect(buildDetail(index, "nova", "deployment")?.status).toBe("error");
    expect(buildDetail(index, "nova", "communication")?.status).toBe("ok");
    expect(buildDetail(index, "redis", "deployment")?.status).toBeUndefined();
  });

  it("filtra por lente antes de recortar: no se pierde ninguno por los de otras lentes", () => {
    const graph = novaStore();
    const many: Finding[] = Array.from({ length: 250 }, (_, i) => ({
      nodeId: "redis",
      lens: "security",
      severity: "error",
      message: `hallazgo ${i}`,
    }));
    graph.findings.push(...many);
    const data = buildDetail(indexGraph(graph), "redis", "data");
    expect(data?.findings.map((finding) => finding.lens)).toEqual(["data"]);
  });

  it("toma la URL del repo de analysis.sources", () => {
    const graph = novaStore();
    graph.analysis.sources = graph.analysis.sources.map((source) =>
      source.name === "nova-web" ? { ...source, url: "https://example.com/nova-web" } : source,
    );
    expect(buildDetail(indexGraph(graph), "web")?.location?.repoUrl).toBe(
      "https://example.com/nova-web",
    );
  });
});

/** El hallazgo es de `ancestor` o de uno de sus descendientes. */
function isInside(graph: Graph, finding: Finding, ancestor: string): boolean {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  let current = byId.get(finding.nodeId);
  while (current) {
    if (current.id === ancestor) return true;
    current = current.parentId === undefined ? undefined : byId.get(current.parentId);
  }
  return false;
}
