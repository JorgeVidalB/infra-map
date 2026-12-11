import { describe, expect, it } from "vitest";
import {
  globMatch,
  isLikelyApp,
  MAX_MATCH_STEPS,
  matchMembers,
  MAX_PATTERN_STARS,
  MAX_WORKSPACE_PATTERNS,
  normalizePattern,
  segmentMatch,
} from "./workspace.ts";

const dirs = [
  "",
  "apps/web",
  "apps/backend",
  "apps/web/test/fixture",
  "packages/ui",
  "packages/ui/button",
  "packages/test",
  "tools/x",
];

describe("matchMembers (ADR-015, E2)", () => {
  it("compara con * y ** y aplica negaciones al final", () => {
    expect([...matchMembers(["apps/*", "packages/**", "!**/test"], dirs)].toSorted()).toEqual([
      "apps/backend",
      "apps/web",
      "packages/ui",
      "packages/ui/button",
    ]);
  });

  it("normaliza ./ inicial y / final; la raíz nunca es miembro", () => {
    expect([...matchMembers(["./apps/web/", "*"], dirs)]).toEqual(["apps/web"]);
    expect(matchMembers(["**"], [""]).size).toBe(0);
  });

  it("ignora patrones peligrosos o no válidos", () => {
    expect(matchMembers(["../fuera", "/abs/*", "apps/../x", "", "!"], dirs).size).toBe(0);
    expect(
      matchMembers(["apps/{web,api}", "apps/@(web)", "apps/[wa]*", "apps/we?"], dirs).size,
    ).toBe(0);
  });

  it("usa como mucho MAX_WORKSPACE_PATTERNS patrones", () => {
    const patterns = [
      ...Array.from({ length: MAX_WORKSPACE_PATTERNS }, (_, i) => `nada${i}`),
      "apps/*",
    ];
    expect(matchMembers(patterns, dirs).size).toBe(0);
  });

  it("con patrones y carpetas hostiles, el presupuesto de pasos corta a tiempo", () => {
    const hostile = `${"*a".repeat(MAX_PATTERN_STARS / 2)}b`;
    const longDirs = Array.from({ length: 20_000 }, (_, i) => `${"a".repeat(250)}${i}`);
    const patterns = Array.from({ length: MAX_WORKSPACE_PATTERNS }, () => hostile);
    const budget = { steps: MAX_MATCH_STEPS };
    const start = performance.now();
    matchMembers(patterns, longDirs, budget);
    expect(budget.steps).toBeLessThanOrEqual(0);
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it("al agotar el presupuesto, el resultado es determinista", () => {
    const many = Array.from({ length: 100 }, (_, i) => `d${String(i).padStart(3, "0")}`);
    const first = matchMembers(["*"], many, { steps: 200 });
    expect(first.size).toBeGreaterThan(0);
    expect(first.size).toBeLessThan(100);
    expect([...matchMembers(["*"], many, { steps: 200 })]).toEqual([...first]);
  });
});

/** Compara un patrón y una ruta escritos con `/`. */
const match = (pattern: string, path: string) => globMatch(pattern.split("/"), path.split("/"));

describe("globMatch y segmentMatch", () => {
  it.each([
    ["apps/*", "apps/web", true],
    ["apps/*", "apps/web/x", false],
    ["apps/*", "apps", false],
    ["apps/**", "apps/web/x", true],
    ["apps/**", "apps", true],
    ["**/test", "a/b/test", true],
    ["**/test", "test", true],
    ["**/test/**", "a/test/b/c", true],
    ["packages/*-ui", "packages/web-ui", true],
    ["packages/*-ui", "packages/web-api", false],
    ["*", ".tools", false],
    ["**", "a/.hidden/b", false],
    [".tools/*", ".tools/eval", true],
    ["@scope/*", "@scope/pkg", true],
  ])("%s ~ %s → %s", (pattern, path, expected) => {
    expect(match(pattern, path)).toBe(expected);
  });

  it("segmentMatch con varios *", () => {
    expect(segmentMatch("*a*b*", "xxaxxbxx")).toBe(true);
    expect(segmentMatch("*a*b", "xxaxxbxx")).toBe(false);
    expect(segmentMatch("**", "abc")).toBe(true);
  });

  it("es polinómico: el patrón que cuelga a path.matchesGlob responde al instante", () => {
    const start = performance.now();
    expect(segmentMatch(`${"*a".repeat(50)}b`, "a".repeat(5000))).toBe(false);
    expect(match(`${"**/".repeat(50)}x`, Array.from({ length: 200 }, () => "a").join("/"))).toBe(
      false,
    );
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("normalizePattern", () => {
  it("acepta patrones normales y negados", () => {
    expect(normalizePattern("apps/*")).toMatchObject({ glob: "apps/*", negated: false });
    expect(normalizePattern("!**/test/**")).toMatchObject({ glob: "**/test/**", negated: true });
    expect(normalizePattern("@scope/pkg")).toMatchObject({ glob: "@scope/pkg", negated: false });
  });

  it("rechaza demasiados comodines o patrones largos", () => {
    expect(normalizePattern("*".repeat(MAX_PATTERN_STARS + 1))).toBeUndefined();
    expect(normalizePattern(`a/${"b".repeat(600)}`)).toBeUndefined();
  });
});

describe("isLikelyApp (ADR-015, E3)", () => {
  it.each(["", "frontend", "apps/backend", "services/billing"])("%s puede ser app", (dir) => {
    expect(isLikelyApp(dir)).toBe(true);
  });

  it.each([
    "test",
    "a/tests/b",
    "__tests__/x",
    "fixtures",
    "examples/demo",
    "docs",
    "e2e",
    ".github/x",
  ])("%s no es app", (dir) => {
    expect(isLikelyApp(dir)).toBe(false);
  });
});
