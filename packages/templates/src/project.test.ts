import { describe, expect, it } from "vitest";

import { renderProject } from "./project.ts";

const pathsOf = (...args: Parameters<typeof renderProject>) =>
  renderProject(...args).map(({ path }) => path);

describe("proyecto nuevo (ADR-063)", () => {
  it("una web con una API: cada una en su carpeta y un README general", () => {
    const files = renderProject("Mi.Tienda", { web: true, api: "api-go" });
    const paths = files.map(({ path }) => path);
    expect(paths).toEqual(expect.arrayContaining(["README.md", "web/package.json", "api/go.mod"]));
    expect(paths.filter((path) => !/^(?:web|api)\//.test(path))).toEqual(["README.md"]);
    expect(new Set(paths).size).toBe(paths.length);
    expect(files[0]?.text).toMatch(/^# Mi\.Tienda\n/);
    expect(files[0]?.text).toContain("Conectar la web con la API");
    expect(files[0]?.text).toContain("«PowerShell» en Windows");
    expect(files[0]?.text).toContain("`http://localhost`");
  });

  it("una sola pieza: el README no habla de la otra", () => {
    const [readme] = renderProject("tienda", { web: false, api: "api-python" });
    expect(readme?.text).toContain("uv run uvicorn");
    expect(readme?.text).not.toContain("web");
    expect(pathsOf("tienda", { web: true, api: null })).not.toContain("api/README.md");
  });

  it("no crea nada sin piezas ni con un nombre raro", () => {
    expect(() => renderProject("tienda", { web: false, api: null })).toThrow("al menos una pieza");
    expect(() => renderProject("a\n# b", { web: true, api: null })).toThrow("no válido");
  });
});
