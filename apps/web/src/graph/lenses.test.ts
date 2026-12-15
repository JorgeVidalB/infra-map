import { EDGE_KINDS, LENSES } from "@infra-map/graph-schema/constants";
import { describe, expect, it } from "vitest";
import {
  ALL_LENSES,
  isHotEdge,
  isLens,
  LENS_EDGE_KINDS,
  LENS_SLUGS,
  lensFromSlug,
  viewLensTotals,
  type LensStats,
} from "./lenses.ts";

const viewNode = (ref: boolean, lenses?: LensStats) => ({ ref, lenses });

describe("lentes (tarea 5.4, ADR-030)", () => {
  it("solo acepta las lentes del contrato", () => {
    for (const lens of LENSES) expect(isLens(lens)).toBe(true);
    for (const value of ["seguridad", "all", "", "__proto__", "toString", 1, null, undefined]) {
      expect(isLens(value)).toBe(false);
    }
  });

  it("lee `?lente=` solo con un nombre de la lista (W3)", () => {
    for (const lens of LENSES) expect(lensFromSlug(LENS_SLUGS[lens])).toBe(lens);
    for (const value of [
      null,
      "",
      "security",
      "Seguridad",
      "seguridad ",
      "comunicación",
      "__proto__",
      "constructor",
      "<script>",
    ]) {
      expect(lensFromSlug(value)).toBeUndefined();
    }
  });

  it("resalta los tipos de arista de cada lente; con Todo, ninguno (W2)", () => {
    expect(isHotEdge("communication", "https")).toBe(true);
    expect(isHotEdge("communication", "http")).toBe(true);
    expect(isHotEdge("communication", "websocket")).toBe(true);
    expect(isHotEdge("security", "http")).toBe(true);
    expect(isHotEdge("security", "https")).toBe(false);
    expect(isHotEdge("communication", "import")).toBe(false);
    for (const kind of EDGE_KINDS) expect(isHotEdge(ALL_LENSES, kind)).toBe(false);
    // Solo tipos del contrato.
    for (const lens of LENSES) {
      for (const kind of LENS_EDGE_KINDS[lens]) expect(EDGE_KINDS).toContain(kind);
    }
  });

  it("suma las alertas de los nodos de la vista, sin los ref, con la peor severidad", () => {
    const totals = viewLensTotals([
      viewNode(false, { security: { worst: "warn", alerts: 2 } }),
      viewNode(false, {
        security: { worst: "error", alerts: 1 },
        data: { worst: "ok", alerts: 0 },
      }),
      viewNode(true, { security: { worst: "error", alerts: 9 } }),
      viewNode(false),
    ]);
    expect(totals.security).toEqual({ alerts: 3, worst: "error" });
    expect(totals.data).toEqual({ alerts: 0 });
    expect(totals.communication).toEqual({ alerts: 0 });
  });
});
