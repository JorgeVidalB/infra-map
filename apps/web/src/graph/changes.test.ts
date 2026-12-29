import { describe, expect, it } from "vitest";
import { changesText, isUnchanged, sameAnalyzer } from "./changes.ts";

const NONE = {
  nodesAdded: 0,
  nodesRemoved: 0,
  nodesChanged: 0,
  edgesAdded: 0,
  edgesRemoved: 0,
  problemsAdded: 0,
  problemsRemoved: 0,
};

describe("historial de un proyecto (ADR-066)", () => {
  it("resume solo lo que cambió", () => {
    expect(changesText(NONE)).toBe("Sin cambios en el mapa");
    expect(changesText({ ...NONE, nodesAdded: 1, edgesRemoved: 2, problemsRemoved: 1 })).toBe(
      "1 pieza nueva, 2 conexiones menos, 1 aviso menos",
    );
    expect(changesText({ ...NONE, nodesChanged: 1 })).toBe("1 pieza cambió");
  });

  it("dice cuántas piezas solo cambiaron de nombre", () => {
    expect(changesText({ ...NONE, nodesChanged: 1 }, 1)).toBe("1 pieza cambió de nombre");
    expect(changesText({ ...NONE, nodesChanged: 3 }, 2)).toBe(
      "2 piezas cambiaron de nombre, 1 pieza cambió",
    );
  });

  it("sin cuentas no dice que no cambió nada", () => {
    expect(isUnchanged({ changes: NONE })).toBe(true);
    expect(isUnchanged({ changes: undefined })).toBe(false);
  });

  it("solo sabe si es el mismo analizador si los dos llevan su huella", () => {
    expect(sameAnalyzer("0.0.0+a", "0.0.0+a")).toBe(true);
    expect(sameAnalyzer("0.0.0+a", "0.0.0+b")).toBe(false);
    expect(sameAnalyzer("0.0.0", "0.0.0")).toBeUndefined();
    expect(sameAnalyzer(undefined, "0.0.0+b")).toBeUndefined();
  });
});
