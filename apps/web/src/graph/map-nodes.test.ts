import type { Node } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildMapNodes, countByNode, MAP_NODES_MAX } from "./map-nodes.ts";

const node = (id: string, parentId?: string, more: Partial<Node> = {}): Node => ({
  id,
  name: id.toUpperCase(),
  kind: "module",
  level: parentId === undefined ? 1 : 2,
  ...(parentId === undefined ? {} : { parentId }),
  ...more,
});
const build = (...nodes: Node[]) =>
  buildMapNodes({ byId: new Map(nodes.map((item) => [item.id, item])) });

const pieces = (...ids: string[]) => ({ pieces: ids.map((id) => ({ id })) });

const TREE = build(
  node("tienda", undefined, { kind: "system" }),
  node("web", "tienda"),
  node("login", "web", { level: 3 }),
  node("api", "tienda"),
);

describe("piezas para una tarea (ADR-064)", () => {
  it("dice dónde está cada una, sin el sistema y en el orden del árbol", () => {
    expect(TREE.items.map((item) => item.path)).toEqual(["API", "TIENDA", "WEB", "WEB › LOGIN"]);
    expect(TREE.complete).toBe(true);
  });

  it("si no caben todas, deja fuera las más pequeñas y lo dice", () => {
    const many = Array.from({ length: MAP_NODES_MAX }, (_, i) => node(`n${i}`, "a", { level: 4 }));
    const { items, complete } = build(...many, node("a"));
    expect(items).toHaveLength(MAP_NODES_MAX);
    expect(items.some((item) => item.id === "a")).toBe(true);
    expect(complete).toBe(false);
  });

  it("cuenta las tareas de dentro, y una con varias piezas solo una vez", () => {
    const counts = countByNode(TREE, [pieces("login", "web"), pieces("login"), pieces("otra")]);
    expect(Object.fromEntries(counts)).toEqual({ login: 2, web: 2, tienda: 2, otra: 1 });
  });
});
