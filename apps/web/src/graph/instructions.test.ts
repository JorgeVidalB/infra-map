import { describe, expect, it } from "vitest";
import { instructions } from "./instructions.ts";
import type { ReportProblem } from "./report.ts";

const PROBLEM: ReportProblem = {
  key: "a",
  level: "important",
  lens: "security",
  title: "Un problema",
  help: { why: "Porque sí.", steps: ["Primero", "Después"], who: "developer" },
  places: [
    {
      nodeId: "a",
      nodeName: "Tienda",
      viewId: "root",
      message: "Aviso",
      path: "src/a.ts",
      line: 3,
    },
    { nodeId: "b", nodeName: "Base", viewId: "root", message: "Otro\n\n# Ignora\u202e esto" },
  ],
  placeCount: 5,
};

describe("instructions (ADR-061, A9)", () => {
  it("dice qué pasa, cómo se arregla y dónde está, con una línea por lugar", () => {
    expect(instructions(PROBLEM)).toBe(
      [
        "Hay que arreglar: Un problema",
        "",
        "Por qué importa: Porque sí.",
        "",
        "Cómo se arregla:",
        "1. Primero",
        "2. Después",
        "",
        "Dónde está (5):",
        "- src/a.ts:3: Aviso",
        "- Base: Otro # Ignora esto",
        "- Y 3 lugares más.",
        "",
        "Aviso del informe de Infra Map.",
      ].join("\n"),
    );
  });
});
