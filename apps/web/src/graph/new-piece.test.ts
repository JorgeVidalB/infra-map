import type { Graph } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildPieceHints, FOLDERS_MAX } from "./new-piece.ts";

const app = (id: string, tech: string[] = [], kind = "backend") =>
  ({
    id,
    name: id,
    kind,
    level: 2,
    tech: tech.map((name) => ({ name })),
  }) as Graph["nodes"][number];

describe("buildPieceHints (ADR-062)", () => {
  it("propone primero la carpeta con más piezas, y siempre la raíz", () => {
    const nodes = [app("app:libs/a"), app("app:apps/a"), app("app:apps/b"), app("svc:x/db")];
    expect(buildPieceHints({ nodes }).folders).toEqual(["apps", "libs", ""]);
    expect(buildPieceHints({ nodes: [app("app:api"), app("app:web/x")] }).folders).toEqual([
      "",
      "web",
    ]);
    expect(buildPieceHints({ nodes: [app("app:.")] }).folders).toEqual([""]);
  });

  it("toma el lenguaje de las API, no el de otras piezas", () => {
    const nodes = [
      app("app:a", ["Gin", "Golang"]),
      app("app:b", ["Python"], "module"),
      app("app:c", ["Python"], "module"),
    ];
    expect(buildPieceHints({ nodes }).apiLanguage).toBe("go");
    expect(buildPieceHints({ nodes: [app("app:a", ["NodeJS"])] }).apiLanguage).toBeUndefined();
  });

  it("no ofrece más de las que caben", () => {
    const nodes = Array.from({ length: 50 }, (_, index) => app(`app:c${index}/x`));
    expect(buildPieceHints({ nodes }).folders).toHaveLength(FOLDERS_MAX + 1);
  });
});
