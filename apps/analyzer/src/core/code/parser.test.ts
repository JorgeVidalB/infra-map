import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CodeParser, CodeTimeoutError } from "./parser.ts";

let code: CodeParser;
beforeAll(async () => {
  code = await CodeParser.create();
});
afterAll(() => code.delete());

const FAR = () => performance.now() + 10_000;

describe("CodeParser (ADR-027, C1)", () => {
  it("carga las cuatro gramáticas y consulta el árbol", async () => {
    const samples = {
      javascript: "fetch('/a')",
      typescript: "const a: string = fetch('/a')",
      tsx: "const A = () => <b onClick={() => fetch('/a')} />",
    } as const;
    for (const [language, text] of Object.entries(samples)) {
      const lang = language as keyof typeof samples;
      // oxlint-disable-next-line no-await-in-loop -- un parser compartido
      const query = await code.query(lang, "(call_expression function: (identifier) @f)");
      // oxlint-disable-next-line no-await-in-loop -- un parser compartido
      const names = await code.withTree(lang, text, FAR(), (root) =>
        code.matches(query, root, FAR()).map((m) => m[0]?.node.text),
      );
      expect(names).toEqual(["fetch"]);
    }
    const py = await code.query("python", "(call function: (identifier) @f)");
    const names = await code.withTree("python", "print(1)\n", FAR(), (root) =>
      code.matches(py, root, FAR()).map((m) => m[0]?.node.text),
    );
    expect(names).toEqual(["print"]);
  });

  it("tolera errores de sintaxis: el árbol se recupera", async () => {
    const query = await code.query("javascript", "(call_expression function: (identifier) @f)");
    const names = await code.withTree("javascript", "fetch('/a'); {{{ ;; fetch(", FAR(), (root) =>
      code.matches(query, root, FAR()).map((m) => m[0]?.node.text),
    );
    expect(names).toContain("fetch");
  });

  it("cancela el parseo al pasar el plazo", async () => {
    const big = "a = [".repeat(20_000) + "]".repeat(20_000);
    await expect(code.withTree("python", big, performance.now() - 1, () => 1)).rejects.toThrow(
      CodeTimeoutError,
    );
    // El parser sigue usable después.
    expect(await code.withTree("python", "x = 1\n", FAR(), (root) => root.type)).toBe("module");
  });

  it("anidamiento hostil: termina y no rompe el proceso", async () => {
    const deep = `${"(".repeat(50_000)}1${")".repeat(50_000)}`;
    const start = performance.now();
    const type = await code.withTree("javascript", deep, FAR(), (root) => root.type);
    expect(type).toBe("program");
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});
