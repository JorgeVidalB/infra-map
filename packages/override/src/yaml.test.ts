import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "./fake-secret.ts";
import { parseYaml, YAML_MAX_DEPTH, YAML_MAX_KEYS, yamlEntries } from "./yaml.ts";

const keys = (count: number) => Array.from({ length: count }, (_, index) => `k${index}`);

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

  it.each([
    ["listas en bloque", "- ".repeat(100_000)],
    ["claves en bloque", "? ".repeat(100_000)],
    ["mapas en línea", "{a: ".repeat(60_000)],
    ["claves en un mapa", keys(40_000).join(": 1\n")],
    ["claves en un mapa en línea", `{${keys(40_000).join(", ")}}`],
  ])("para pronto con demasiados niveles o claves: %s", (_label, text) => {
    const start = performance.now();
    expect(parseYaml(text)).toBeUndefined();
    // Sin los límites, los de las claves tardan decenas de segundos.
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("acepta un archivo grande dentro de los límites", () => {
    const names = keys(YAML_MAX_KEYS - 1);
    expect(Object.keys(parseYaml(names.map((key) => `${key}: 1\n`).join("")) as object)).toEqual(
      names,
    );
    const levels = YAML_MAX_DEPTH - 10;
    expect(parseYaml(`${"[".repeat(levels)}${"]".repeat(levels)}`)).toBeDefined();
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

describe("yamlEntries (ADR-067)", () => {
  it("da cada texto y número con su ruta, su documento y dónde empieza", () => {
    const text = "a:\n  b: x\n  c: [y]\n---\nd: 5\n";
    expect(yamlEntries(text)).toEqual([
      { path: ["a", "b"], value: "x", offset: text.indexOf("x"), document: 0 },
      { path: ["d"], value: "5", offset: text.indexOf("5"), document: 1 },
    ]);
  });

  it.each([
    ["sintaxis rota", "a: [1, 2\n"],
    ["vacío", ""],
    ["un alias que se contiene a sí mismo", "a: &x\n  b: *x\n"],
    ["anidamiento profundo", `x: ${"[".repeat(200_000)}${"]".repeat(200_000)}`],
    [
      "demasiadas claves",
      keys(YAML_MAX_KEYS + 2)
        .map((key) => `${key}: 1\n`)
        .join(""),
    ],
  ])("nada con: %s", (_label, text) => {
    expect(yamlEntries(text)).toEqual([]);
  });
});
