import { describe, expect, it } from "vitest";
import { codeLanguage, hasLongLine, MAX_LINE_LENGTH } from "./files.ts";

describe("archivos de código (ADR-028, L3)", () => {
  it("elige la gramática por extensión", () => {
    expect(codeLanguage("src/a.js")).toBe("javascript");
    expect(codeLanguage("src/a.jsx")).toBe("javascript");
    expect(codeLanguage("src/a.mjs")).toBe("javascript");
    expect(codeLanguage("src/a.cjs")).toBe("javascript");
    expect(codeLanguage("src/a.ts")).toBe("typescript");
    expect(codeLanguage("src/a.mts")).toBe("typescript");
    expect(codeLanguage("src/A.tsx")).toBe("tsx");
    expect(codeLanguage("app/main.py")).toBe("python");
    expect(codeLanguage("app/main.PY")).toBe("python");
    expect(codeLanguage("README.md")).toBeUndefined();
    expect(codeLanguage("go/main.go")).toBeUndefined();
  });

  it("salta tests, declaraciones y minificados", () => {
    const skipped = [
      "src/a.test.ts",
      "src/a.spec.tsx",
      "src/__tests__/a.ts",
      "test/a.js",
      "app/tests/views.py",
      "app/test_views.py",
      "app/views_test.py",
      "app/conftest.py",
      "src/types.d.ts",
      "public/lib.min.js",
      ".semgrep/rules/requests.py",
      "web/.storybook/main.ts",
    ];
    for (const file of skipped) expect(codeLanguage(file)).toBeUndefined();
    expect(codeLanguage("src/testing/api.ts")).toBe("typescript");
    expect(codeLanguage("src/contest.py")).toBe("python");
    expect(codeLanguage("main.py")).toBe("python");
    expect(codeLanguage("./main.py")).toBe("python");
  });

  it("detecta líneas largas (minificado o generado)", () => {
    expect(hasLongLine("a\nb\n")).toBe(false);
    expect(hasLongLine(`${"x".repeat(MAX_LINE_LENGTH)}\n`)).toBe(false);
    expect(hasLongLine(`a\n${"x".repeat(MAX_LINE_LENGTH + 1)}`)).toBe(true);
    expect(hasLongLine("")).toBe(false);
  });
});
