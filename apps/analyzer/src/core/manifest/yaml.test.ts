import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { parseYaml } from "./yaml.ts";

describe("parseYaml (ADR-015, E1)", () => {
  it("lee YAML normal", () => {
    expect(parseYaml("packages:\n  - apps/*\n  - '!**/test/**'\n")).toEqual({
      packages: ["apps/*", "!**/test/**"],
    });
    expect(parseYaml("")).toBeNull();
  });

  it.each([
    ["tag de JS", "x: !!js/function '() => 1'\n"],
    ["tag propio", "x: !secreto valor\n"],
    ["clave repetida", "a: 1\na: 2\n"],
    ["varios documentos", "a: 1\n---\nb: 2\n"],
    ["sintaxis rota", "a: [1, 2\n"],
    ["anidamiento profundo", `x: ${"[".repeat(200_000)}${"]".repeat(200_000)}`],
  ])("rechaza: %s", (_label, text) => {
    expect(parseYaml(text)).toBeUndefined();
  });

  it("rechaza una bomba de alias sin agotar la memoria", () => {
    let bomb = "a: &a [x, x, x, x, x, x, x, x, x, x]\n";
    for (let i = 1; i < 10; i++) {
      const ref = i === 1 ? "*a" : `*b${i - 1}`;
      bomb += `b${i}: &b${i} [${Array.from({ length: 10 }, () => ref).join(", ")}]\n`;
    }
    expect(parseYaml(bomb)).toBeUndefined();
  });

  it("no fusiona claves << ni contamina prototipos", () => {
    expect(parseYaml("a: &a {x: 1}\nb: {<<: *a}\n")).toEqual({
      a: { x: 1 },
      b: { "<<": { x: 1 } },
    });
    parseYaml("__proto__: {polluted: si}\n");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("no copia el contenido a ningún error (no lanza)", () => {
    expect(() => parseYaml(`clave: [${FAKE_SECRET}`)).not.toThrow();
  });
});
