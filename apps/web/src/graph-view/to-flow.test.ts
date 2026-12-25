import { describe, expect, it } from "vitest";
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";
import { edgeGeometry, toFlow } from "./to-flow.ts";

const node = (id: string, extra: Partial<PlacedNode> = {}): PlacedNode => ({
  id,
  name: id,
  kind: "backend",
  level: 1,
  ref: false,
  hasChildren: true,
  x: 10,
  y: 20,
  width: 178,
  height: 96,
  ...extra,
});

const view: LaidOutView = {
  id: "root",
  source: "elk",
  trail: [{ id: "root", name: "Proyecto" }],
  nodes: [node("a"), node("b", { ref: true, x: 400 }), node("c", { hasChildren: false, y: 300 })],
  edges: [
    { id: "a>b", from: "a", to: "b", kind: "import", implicit: true },
    { id: "a>c", from: "a", to: "c", kind: "https", label: "REST", implicit: false },
  ],
};

describe("toFlow", () => {
  it("coloca los nodos con su tamaño fijo y sin interacción de edición", () => {
    const { nodes } = toFlow(view, () => true);
    expect(nodes[0]).toMatchObject({
      id: "a",
      type: "infra",
      position: { x: 10, y: 20 },
      width: 178,
      height: 96,
      draggable: false,
      connectable: false,
    });
  });

  it("deja llegar el ratón al botón del nodo", () => {
    const { nodes } = toFlow(view, () => true);
    expect(nodes.map((n) => n.style?.pointerEvents)).toEqual(["all", "all", "all"]);
  });

  it("marca el nodo seleccionado (tarea 4.4)", () => {
    const { nodes } = toFlow(view, () => true, "c");
    expect(nodes.map((n) => n.data.selected)).toEqual([false, false, true]);
  });

  it("nunca deja entrar en un nodo ref, y respeta canEnter en el resto", () => {
    const { nodes } = toFlow(view, (candidate) => candidate.hasChildren);
    expect(nodes.map((n) => n.data.enterable)).toEqual([true, false, false]);
    expect(nodes.map((n) => n.data.selected)).toEqual([false, false, false]);
  });

  it("marca las aristas de código como discontinuas y las implícitas", () => {
    const { edges } = toFlow(view, () => true);
    expect(edges[0]?.className).toContain("im-edge-dashed");
    expect(edges[0]?.className).toContain("im-edge-implicit");
    expect(edges[1]?.className).not.toContain("im-edge-dashed");
    expect(edges[1]).toMatchObject({ source: "a", target: "c", label: "REST" });
  });

  it("descarta las aristas entre nodos que no están en la vista", () => {
    const broken: LaidOutView = {
      ...view,
      edges: [{ id: "a>x", from: "a", to: "x", kind: "https", implicit: false }],
    };
    expect(toFlow(broken, () => true).edges).toEqual([]);
  });
});

describe("toFlow con una lente (tarea 5.4, W2)", () => {
  const lensView: LaidOutView = {
    ...view,
    nodes: [
      node("a", { lenses: { security: { worst: "warn", alerts: 1 } } }),
      node("b", { ref: true, x: 400 }),
      node("c", { hasChildren: false, y: 300 }),
      node("d", { x: 700 }),
    ],
  };

  it("con Todo no atenúa ni resalta nada", () => {
    const { nodes, edges } = toFlow(lensView, () => true);
    expect(nodes.map((n) => n.data.dimmed)).toEqual([false, false, false, false]);
    expect(nodes.every((n) => n.data.lens === "all")).toBe(true);
    expect(edges.map((e) => e.className)).not.toContain("im-edge-hot");
    expect(edges.map((e) => e.className)).not.toContain("im-edge-faint");
  });

  it("atenúa los nodos sin hallazgos de la lente que no tocan una arista resaltada", () => {
    const security = toFlow(lensView, () => true, undefined, "security");
    // a tiene hallazgos; b, c y d no, y ninguna de sus aristas es de seguridad.
    expect(security.nodes.map((n) => n.data.dimmed)).toEqual([false, true, true, true]);
    const communication = toFlow(lensView, () => true, undefined, "communication");
    // a → c es `https`: los dos extremos tienen datos de comunicación.
    expect(communication.nodes.map((n) => n.data.dimmed)).toEqual([false, true, false, true]);
  });

  it("resalta las aristas de la lente y deja tenues las demás", () => {
    const { edges } = toFlow(lensView, () => true, undefined, "communication");
    expect(edges[0]?.className).toContain("im-edge-faint");
    expect(edges[1]?.className).toContain("im-edge-hot");
    expect(edges[1]?.markerEnd).toMatchObject({ color: "var(--accent)" });
    expect(edges[0]?.markerEnd).toMatchObject({ color: "var(--line-strong)" });
  });
});

describe("edgeGeometry", () => {
  const left = node("l", { x: 0, y: 0, width: 100, height: 50 });
  const right = node("r", { x: 300, y: 0, width: 100, height: 50 });

  it("une los bordes de los nodos, no los centros", () => {
    const geometry = edgeGeometry(left, right, false);
    expect(geometry).toMatchObject({ x1: 104, y1: 25, x2: 296, y2: 25, labelX: 200, labelY: 25 });
  });

  it("separa en paralelo una pareja ida/vuelta y acerca cada etiqueta a su origen", () => {
    const there = edgeGeometry(left, right, true);
    const back = edgeGeometry(right, left, true);
    expect(there?.y1).toBe(34);
    expect(back?.y1).toBe(16);
    expect(there?.labelX).toBeLessThan(200);
    expect(back?.labelX).toBeGreaterThan(200);
  });

  it("no dibuja nada entre dos nodos con el mismo centro", () => {
    expect(edgeGeometry(left, left, false)).toBeUndefined();
  });
});
