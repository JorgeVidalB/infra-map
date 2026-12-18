import {
  assertGraph,
  type Edge,
  type Finding,
  type Graph,
  type Node,
} from "@infra-map/graph-schema";
import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { buildView, indexGraph, ROOT_VIEW, type GraphView } from "./views.ts";

type NodeSpec = Pick<Node, "id" | "kind"> & Partial<Node>;

/** Grafo mínimo válido. El nivel sale de la profundidad del padre. */
function makeGraph(specs: NodeSpec[], edges: Edge[] = [], findings: Finding[] = []): Graph {
  const levels = new Map<string, number>();
  const nodes = specs.map((spec) => {
    const level = spec.parentId === undefined ? 1 : (levels.get(spec.parentId) ?? 0) + 1;
    levels.set(spec.id, level);
    return { name: spec.id, level, ...spec };
  });
  return assertGraph({
    schemaVersion: "0.2.0",
    analysis: {
      generatedAt: "2026-12-11T00:00:00Z",
      generator: { name: "test", version: "0" },
      sources: [{ name: "repo" }],
    },
    project: { id: "p", name: "P" },
    nodes,
    edges,
    findings,
  });
}

const ids = (view: GraphView | undefined, ref: boolean) =>
  (view?.nodes ?? [])
    .filter((node) => node.ref === ref)
    .map((node) => node.id)
    .toSorted();

const edgesOf = (view: GraphView | undefined) =>
  (view?.edges ?? []).map(
    (edge) => `${edge.from}>${edge.to}:${edge.kind}${edge.implicit ? "*" : ""}`,
  );

/**
 * sys ─┬─ web ── http      ext
 *      └─ api ─┬─ orders
 *              └─ db
 */
const tree: NodeSpec[] = [
  { id: "sys", kind: "system" },
  { id: "ext", kind: "external" },
  { id: "web", kind: "frontend", parentId: "sys" },
  { id: "http", kind: "module", parentId: "web" },
  { id: "api", kind: "backend", parentId: "sys" },
  { id: "orders", kind: "module", parentId: "api" },
  { id: "db", kind: "module", parentId: "api" },
];

describe("buildView", () => {
  it("la vista raíz son los nodos de nivel 1; la de un nodo, sus hijos", () => {
    const index = indexGraph(makeGraph(tree));
    expect(ids(buildView(index, ROOT_VIEW), false)).toEqual(["ext", "sys"]);
    expect(ids(buildView(index, "sys"), false)).toEqual(["api", "web"]);
    expect(buildView(index, "sys")).toMatchObject({ title: "sys", parentView: ROOT_VIEW });
    expect(buildView(index, "api")).toMatchObject({ parentView: "sys" });
  });

  it("no hay vista de un nodo sin hijos ni de un id desconocido", () => {
    const index = indexGraph(makeGraph(tree));
    expect(buildView(index, "http")).toBeUndefined();
    expect(buildView(index, "no-existe")).toBeUndefined();
  });

  it("proyecta las aristas profundas a los ancestros visibles (implícitas)", () => {
    const graph = makeGraph(tree, [
      { from: "http", to: "orders", kind: "https", label: "REST" },
      { from: "orders", to: "ext", kind: "https" },
    ]);
    const index = indexGraph(graph);
    expect(edgesOf(buildView(index, ROOT_VIEW))).toEqual(["sys>ext:https*"]);
    expect(edgesOf(buildView(index, "sys"))).toEqual(["web>api:https*", "api>ext:https*"]);
    expect(buildView(index, "sys")?.edges[0]?.label).toBe("REST");
  });

  it("una arista explícita gana a una implícita entre los mismos nodos", () => {
    const graph = makeGraph(tree, [
      { from: "http", to: "orders", kind: "https" },
      { from: "web", to: "api", kind: "grpc" },
      { from: "http", to: "db", kind: "sql" },
    ]);
    expect(edgesOf(buildView(indexGraph(graph), "sys"))).toEqual(["web>api:grpc"]);
  });

  it("dibuja como ref el nodo de otra rama, colgado del mismo ancestro que la vista", () => {
    const graph = makeGraph(tree, [
      { from: "http", to: "orders", kind: "https" },
      { from: "orders", to: "ext", kind: "https" },
    ]);
    const index = indexGraph(graph);
    const web = buildView(index, "web");
    expect(ids(web, false)).toEqual(["http"]);
    expect(ids(web, true)).toEqual(["api"]);
    expect(edgesOf(web)).toEqual(["http>api:https*"]);
    const api = buildView(index, "api");
    expect(ids(api, true)).toEqual(["ext", "web"]);
    expect(api?.nodes.find((node) => node.id === "ext")).toMatchObject({ ref: true });
  });

  it("omite aristas internas, hacia la propia vista y entre dos refs", () => {
    const graph = makeGraph(tree, [
      { from: "orders", to: "db", kind: "sql" },
      { from: "http", to: "sys", kind: "depends" },
      { from: "web", to: "ext", kind: "https" },
    ]);
    const index = indexGraph(graph);
    expect(edgesOf(buildView(index, "api"))).toEqual(["orders>db:sql"]);
    expect(edgesOf(buildView(index, "sys"))).toEqual(["web>ext:https"]);
    // En la vista de api, web → ext no toca a nada de la vista.
    expect(ids(buildView(index, "api"), true)).toEqual([]);
  });

  it("el estado es la peor severidad del nodo y sus descendientes", () => {
    const graph = makeGraph(
      tree,
      [],
      [
        { nodeId: "orders", lens: "security", severity: "warn", message: "m" },
        { nodeId: "db", lens: "data", severity: "error", message: "m" },
        { nodeId: "http", lens: "security", severity: "ok", message: "m" },
      ],
    );
    const index = indexGraph(graph);
    const status = (viewId: string) =>
      Object.fromEntries(buildView(index, viewId)?.nodes.map((n) => [n.id, n.status]) ?? []);
    expect(status(ROOT_VIEW)).toEqual({ sys: "error", ext: undefined });
    expect(status("sys")).toEqual({ web: "ok", api: "error" });
    expect(status("api")).toEqual({ orders: "warn", db: "error" });
  });

  it("resume cada lente con sus descendientes: peor severidad y alertas (tarea 5.4, W1)", () => {
    const graph = makeGraph(
      tree,
      [],
      [
        { nodeId: "orders", lens: "security", severity: "warn", message: "m" },
        { nodeId: "orders", lens: "security", severity: "ok", message: "m" },
        { nodeId: "db", lens: "security", severity: "error", message: "m" },
        { nodeId: "http", lens: "communication", severity: "ok", message: "m" },
        // `info` no sube la severidad ni cuenta como alerta (ADR-041).
        { nodeId: "http", lens: "communication", severity: "info", message: "m" },
        { nodeId: "orders", lens: "security", severity: "info", message: "m" },
      ],
    );
    const index = indexGraph(graph);
    const lenses = (viewId: string) =>
      Object.fromEntries(buildView(index, viewId)?.nodes.map((n) => [n.id, n.lenses]) ?? []);
    expect(lenses(ROOT_VIEW)).toEqual({
      sys: {
        security: { worst: "error", alerts: 2 },
        communication: { worst: "ok", alerts: 0 },
      },
      ext: undefined,
    });
    expect(lenses("sys")).toEqual({
      web: { communication: { worst: "ok", alerts: 0 } },
      api: { security: { worst: "error", alerts: 2 } },
    });
    expect(lenses("api")).toEqual({
      orders: { security: { worst: "warn", alerts: 1 } },
      db: { security: { worst: "error", alerts: 1 } },
    });
  });

  it("marca si un nodo tiene hijos y calcula la línea secundaria", () => {
    const graph = makeGraph([
      { id: "sys", kind: "system", activity: { windowDays: 7, changes: 29 } },
      { id: "web", kind: "frontend", parentId: "sys", tech: [{ name: "React", version: "19" }] },
    ]);
    const index = indexGraph(graph);
    expect(buildView(index, ROOT_VIEW)?.nodes[0]).toMatchObject({
      hasChildren: true,
      meta: "29 cambios · 7 d",
    });
    expect(buildView(index, "sys")?.nodes[0]).toMatchObject({
      hasChildren: false,
      meta: "React 19",
    });
  });
});

describe("buildView con Nova Store (mismas vistas que el mock)", () => {
  const index = indexGraph(assertGraph(JSON.parse(example)));

  it("nivel 1: actores, sistema y servicios externos", () => {
    const root = buildView(index, ROOT_VIEW);
    expect(ids(root, false)).toEqual(["admins", "aws", "customers", "nova", "stripe"]);
    expect(ids(root, true)).toEqual([]);
  });

  it("nivel 2 de nova: contenedores y Stripe como ref", () => {
    const nova = buildView(index, "nova");
    expect(ids(nova, false)).toEqual(
      ["admin", "api", "cognito", "db", "gateway", "redis", "web", "worker"].toSorted(),
    );
    expect(ids(nova, true)).toEqual(["stripe"]);
  });

  it("nivel 3 de web: gateway y cognito como ref", () => {
    expect(ids(buildView(index, "web"), true)).toEqual(["cognito", "gateway"]);
  });

  it("la ruta (trail) va de la raíz, con el nombre del proyecto, a la vista (tarea 4.3)", () => {
    expect(buildView(index, ROOT_VIEW)?.trail).toEqual([{ id: ROOT_VIEW, name: "Nova Store" }]);
    expect(buildView(index, "auth")?.trail).toEqual([
      { id: ROOT_VIEW, name: "Nova Store" },
      { id: "nova", name: "Nova Store" },
      { id: "web", name: "Tienda web" },
      { id: "auth", name: "Auth y sesión" },
    ]);
  });

  it("todas las vistas del layout del ejemplo cubren sus nodos", () => {
    const { layout } = index.graph;
    for (const [viewId, positions] of Object.entries(layout ?? {})) {
      const view = buildView(index, viewId);
      expect(view?.nodes.map((node) => node.id).toSorted()).toEqual(
        Object.keys(positions).toSorted(),
      );
    }
  });
});
