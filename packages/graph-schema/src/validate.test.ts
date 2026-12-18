import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertGraph, parseGraphJson, SCHEMA_VERSION, validateGraph, type Graph } from "./index.ts";

const example = JSON.parse(
  readFileSync(new URL("../examples/nova-store.graph.json", import.meta.url), "utf8"),
) as Graph;

/** Copia profunda del ejemplo con una modificación, para probar cada regla por separado. */
function variant(change: (g: Graph) => void): unknown {
  const copy = structuredClone(example);
  change(copy);
  return copy;
}

/** Añade una cobertura válida: Go sin soporte en la carpeta del primer nodo con ubicación. */
function withCoverage(g: Graph): void {
  const node = g.nodes.find((n) => n.location !== undefined)!;
  g.coverage = {
    complete: true,
    languages: [{ name: "Go", files: 3, status: "unsupported" }],
    gaps: [
      {
        repo: node.location!.repo,
        path: "api/",
        reason: "unsupported-language",
        language: "Go",
        files: 3,
        nodeId: node.id,
      },
    ],
  };
}

function errorsOf(input: unknown): string[] {
  const result = validateGraph(input);
  return result.ok ? [] : result.errors.map((e) => `${e.path} ${e.message}`);
}

describe("ejemplo Nova Store", () => {
  it("cumple el contrato sin errores ni advertencias", () => {
    const result = validateGraph(example);
    expect(result.ok ? [] : result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("usa la versión actual del esquema", () => {
    expect(example.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it("conserva la jerarquía del mock (4 niveles)", () => {
    const byId = new Map(example.nodes.map((n) => [n.id, n]));
    expect(byId.get("nova")?.level).toBe(1);
    expect(byId.get("web")?.parentId).toBe("nova");
    expect(byId.get("auth")?.parentId).toBe("web");
    expect(byId.get("storage")?.level).toBe(4);
  });
});

describe("validación estructural", () => {
  it.each([
    ["no es un objeto", "graph.json"],
    ["propiedad desconocida", variant((g) => Object.assign(g, { extra: true }))],
    ["tipo de nodo inválido", variant((g) => Object.assign(g.nodes[0]!, { kind: "servidor" }))],
    ["nivel fuera de rango", variant((g) => Object.assign(g.nodes[0]!, { level: 5 }))],
    ["fecha inválida", variant((g) => Object.assign(g.analysis, { generatedAt: "ayer" }))],
    [
      "id con caracteres no permitidos",
      variant((g) => Object.assign(g.nodes[0]!, { id: "<script>" })),
    ],
    [
      "nombre demasiado largo",
      variant((g) => Object.assign(g.nodes[0]!, { name: "x".repeat(201) })),
    ],
    [
      "URL que no es http(s)",
      variant((g) => Object.assign(g.nodes[0]!, { url: "javascript:alert(1)" })),
    ],
    ["lente desconocida", variant((g) => Object.assign(g.findings[0]!, { lens: "seguridad" }))],
    [
      "posición fuera del lienzo",
      variant((g) => Object.assign(g.layout!["root"]!, { nova: { x: 150, y: 0 } })),
    ],
  ])("rechaza: %s", (_, input) => {
    expect(errorsOf(input).length).toBeGreaterThan(0);
  });
});

describe("validación semántica", () => {
  it.each([
    ["id de nodo duplicado", (g: Graph) => g.nodes.push({ ...g.nodes[0]! }), "duplicado"],
    [
      "padre inexistente",
      (g: Graph) =>
        Object.assign(
          g.nodes.find((n) => n.id === "web")!,
          { parentId: "nada" },
        ),
      "padre inexistente",
    ],
    [
      "nivel incoherente con el padre",
      (g: Graph) =>
        Object.assign(
          g.nodes.find((n) => n.id === "web")!,
          { level: 3 },
        ),
      "del padre + 1",
    ],
    [
      "nodo raíz que no es nivel 1",
      (g: Graph) =>
        Object.assign(
          g.nodes.find((n) => n.id === "nova")!,
          { level: 2 },
        ),
      "nivel 1",
    ],
    [
      "arista a nodo inexistente",
      (g: Graph) => g.edges.push({ from: "web", to: "nada", kind: "https" }),
      "inexistente",
    ],
    [
      "arista a sí mismo",
      (g: Graph) => g.edges.push({ from: "web", to: "web", kind: "import" }),
      "consigo mismo",
    ],
    [
      "hallazgo de nodo inexistente",
      (g: Graph) => g.findings.push({ nodeId: "nada", lens: "data", severity: "ok", message: "x" }),
      "inexistente",
    ],
    [
      "repo no declarado",
      (g: Graph) =>
        Object.assign(
          g.nodes.find((n) => n.id === "web")!,
          { location: { repo: "otro", path: "x" } },
        ),
      "no declarado",
    ],
    [
      "id reservado de la vista raíz",
      (g: Graph) =>
        Object.assign(
          g.nodes.find((n) => n.id === "stripe")!,
          { id: "root" },
        ),
      "reservado",
    ],
    ["vista de layout inexistente", (g: Graph) => Object.assign(g.layout!, { nada: {} }), "vista"],
    [
      "versión mayor incompatible",
      (g: Graph) => Object.assign(g, { schemaVersion: "9.0.0" }),
      "incompatible",
    ],
  ])("rechaza: %s", (_, change, expected) => {
    expect(errorsOf(variant(change)).join("\n")).toContain(expected);
  });

  it("detecta ciclos en la jerarquía", () => {
    const input = variant((g) => {
      const a = g.nodes.find((n) => n.id === "nova")!;
      Object.assign(a, { parentId: "web", level: 3 });
    });
    expect(errorsOf(input).join("\n")).toMatch(/ciclo|nivel/);
  });

  it("advierte (sin fallar) si la versión menor es más nueva", () => {
    const [major] = SCHEMA_VERSION.split(".");
    const result = validateGraph(
      variant((g) => Object.assign(g, { schemaVersion: `${major}.999.0` })),
    );
    expect(result.ok).toBe(true);
    expect(result.warnings[0]?.message).toContain("más nueva");
  });

  it("acepta sin advertencias un grafo de una versión menor anterior (0.1.0)", () => {
    const result = validateGraph(variant((g) => Object.assign(g, { schemaVersion: "0.1.0" })));
    expect(result.ok).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("acepta aristas depends (0.2.0)", () => {
    const result = validateGraph(
      variant((g) => {
        const edge = g.edges[0]!;
        Object.assign(edge, { kind: "depends", label: "depends_on" });
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("acepta la cobertura (0.5.0)", () => {
    const result = validateGraph(variant(withCoverage));
    expect(result.ok).toBe(true);
  });

  it("acepta hallazgos info (0.6.0)", () => {
    const result = validateGraph(
      variant((g) => {
        g.findings.push({ nodeId: "web", lens: "security", severity: "info", message: "x" });
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("rechaza huecos de cobertura con repos o nodos inexistentes", () => {
    const errors = errorsOf(
      variant((g) => {
        withCoverage(g);
        Object.assign(g.coverage!.gaps[0]!, { repo: "otro", nodeId: "no-existe" });
      }),
    );
    expect(errors).toEqual([
      "/coverage/gaps/0/repo repositorio no declarado en analysis.sources: otro",
      "/coverage/gaps/0/nodeId nodo inexistente: no-existe",
    ]);
  });

  it("rechaza lenguajes de cobertura repetidos", () => {
    const errors = errorsOf(
      variant((g) => {
        withCoverage(g);
        g.coverage!.languages.push({ name: "Go", files: 1, status: "analyzed" });
      }),
    );
    expect(errors).toEqual(["/coverage/languages/1/name lenguaje duplicado: Go"]);
  });

  it("rechaza un motivo de cobertura desconocido", () => {
    const result = validateGraph(
      variant((g) => {
        withCoverage(g);
        Object.assign(g.coverage!.gaps[0]!, { reason: "otro" });
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("assertGraph lanza un error con el detalle", () => {
    expect(() => assertGraph({})).toThrow(/graph.json inválido/);
  });
});

describe("parseGraphJson", () => {
  const text = readFileSync(new URL("../examples/nova-store.graph.json", import.meta.url), "utf8");

  it("acepta el ejemplo", () => {
    expect(parseGraphJson(text).ok).toBe(true);
  });

  it("no cita el contenido en el error de JSON, solo la posición", () => {
    for (const input of ["CONTENIDO-PRIVADO {", '{"a": CONTENIDO-PRIVADO}', '{"a": 1,\n "b": }']) {
      const errors = errorsOf2(parseGraphJson(input));
      expect(errors).toContain("JSON inválido");
      expect(errors).not.toContain("CONTENIDO");
    }
    // Cuando V8 da la posición, se conserva (sin el texto).
    expect(errorsOf2(parseGraphJson("{ no"))).toBe("JSON inválido (línea 1, columna 3)");
  });

  it("reporta JSON inválido sin lanzar", () => {
    expect(errorsOf2(parseGraphJson("{ no es json"))).toContain("JSON inválido");
  });

  it("rechaza archivos más grandes que el límite", () => {
    expect(errorsOf2(parseGraphJson(text, { maxBytes: 100 }))).toContain("demasiado grande");
  });
});

function errorsOf2(result: ReturnType<typeof parseGraphJson>): string {
  return result.ok ? "" : result.errors.map((e) => e.message).join("\n");
}
