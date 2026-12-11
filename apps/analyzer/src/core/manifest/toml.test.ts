import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { parseToml, TOML_MAX_BYTES } from "./toml.ts";

/** Tiempo de una llamada síncrona, en ms. */
function time(fn: () => unknown): number {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe("parseToml (tarea 3.5, ADR-017, G1)", () => {
  it("lee TOML válido", () => {
    expect(parseToml('[project]\nname = "demo"\ndependencies = ["django>=4"]\n')).toEqual({
      project: { name: "demo", dependencies: ["django>=4"] },
    });
  });

  it("devuelve undefined ante TOML no válido sin propagar el mensaje", () => {
    expect(parseToml(`a = "${FAKE_SECRET}`)).toBeUndefined();
    expect(parseToml("a = 1\na = 2\n")).toBeUndefined();
    expect(parseToml("[a]\n[a]\n")).toBeUndefined();
  });

  it("rechaza archivos de más de 256 KiB", () => {
    const big = `a = "${"x".repeat(TOML_MAX_BYTES)}"\n`;
    expect(parseToml(big)).toBeUndefined();
    // Cuenta bytes UTF-8, no caracteres.
    expect(parseToml(`a = "${"ñ".repeat(TOML_MAX_BYTES / 2)}"\n`)).toBeUndefined();
  });

  it("__proto__ y constructor no contaminan Object.prototype", () => {
    const result = parseToml(
      "__proto__ = { polluted = 1 }\n[a.__proto__]\nx = 1\n[constructor.prototype]\ny = 2\n",
    );
    expect(result).toBeDefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(({} as Record<string, unknown>).y).toBeUndefined();
    expect(Object.hasOwn(result ?? {}, "__proto__")).toBe(true);
  });

  it("entradas hostiles terminan rápido (avisos de DoS de smol-toml)", () => {
    const n = TOML_MAX_BYTES - 1000;
    const hostile = [
      `a = ${"{b=".repeat(20_000)}1${"}".repeat(20_000)}`,
      `a = ${"[".repeat(60_000)}${"]".repeat(60_000)}`,
      `${"#x\n".repeat(n / 3)}a = 1`,
      `a${".a".repeat(n / 2 - 10)} = 1`,
      Array.from({ length: 20_000 }, () => "[[x]]").join("\n"),
      Array.from({ length: 15_000 }, (_, i) => `[t${i}]\na=1`).join("\n"),
      `a = ${"1".repeat(n)}`,
      `a = """${"x".repeat(n)}`,
      Array.from({ length: 15_000 }, (_, i) => `k${i} = 1`).join("\n"),
    ];
    for (const text of hostile) expect(time(() => parseToml(text))).toBeLessThan(1000);
  });
});
