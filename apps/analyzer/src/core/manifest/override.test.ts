import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { OVERRIDE_MAX_BYTES, OVERRIDE_MAX_NODES, parseOverride } from "./override.ts";

const yaml = (...lines: string[]) => `${lines.join("\n")}\n`;

/** El resultado cuando el archivo se acepta; falla el test si se rechaza. */
function accepted(text: string) {
  const parsed = parseOverride(text);
  if (!parsed.ok) throw new Error(`rechazado: ${parsed.reason}`);
  return parsed;
}

describe("parseOverride (tarea 3.6, ADR-019)", () => {
  it("lee correcciones, nodos nuevos, aristas y nodos ocultos", () => {
    const parsed = accepted(
      yaml(
        "version: 1",
        "nodes:",
        "  - id: app:apps/api",
        "    name: '  API de pedidos  '",
        "    kind: backend",
        "    tech: [{name: TypeBox, version: ^1.0.0}, {name: Commander}]",
        "  - id: ext:stripe",
        "    name: Stripe",
        "    kind: external",
        "    url: https://stripe.com",
        "    description: |",
        "      Pagos.",
        "      Solo en producción.",
        "  - id: system",
        "    description: Tienda de ejemplo",
        "edges:",
        "  - {from: app:apps/api, to: ext:stripe, kind: https, label: pagos}",
        "hide: [app:tooling/github, app:tooling/github]",
      ),
    );
    expect(parsed.problems).toEqual([]);
    expect(parsed.nodes).toEqual([
      {
        id: "app:apps/api",
        name: "API de pedidos",
        kind: "backend",
        tech: [{ name: "TypeBox", version: "^1.0.0" }, { name: "Commander" }],
      },
      {
        id: "ext:stripe",
        name: "Stripe",
        kind: "external",
        url: "https://stripe.com",
        description: "Pagos.\nSolo en producción.",
      },
      { id: "system", description: "Tienda de ejemplo" },
    ]);
    expect(parsed.edges).toEqual([
      { from: "app:apps/api", to: "ext:stripe", kind: "https", label: "pagos" },
    ]);
    expect(parsed.hide).toEqual(["app:tooling/github"]);
  });

  it("un archivo vacío de contenido (solo la versión) es válido y no hace nada", () => {
    expect(accepted("version: 1\n")).toMatchObject({ nodes: [], edges: [], hide: [] });
  });

  it.each([
    ["YAML no válido", "version: 1\nnodes: [\n"],
    ["sin versión", "nodes: []\n"],
    ["otra versión", "version: 2\n"],
    ["versión como texto", "version: '1'\n"],
    ["clave desconocida arriba", "version: 1\nservices: []\n"],
    ["nodes no es una lista", "version: 1\nnodes: {id: x}\n"],
    ["no es un mapa", "- version: 1\n"],
    ["tag desconocido", "version: 1\nnodes: !!js/function 'x'\n"],
    ["clave repetida", "version: 1\nversion: 1\n"],
    ["varios documentos", "version: 1\n---\nversion: 1\n"],
  ])("rechaza el archivo entero: %s", (_, text) => {
    expect(parseOverride(text).ok).toBe(false);
  });

  it("rechaza el archivo si pasa de los topes de tamaño o de entradas", () => {
    expect(parseOverride(`version: 1\n#${"x".repeat(OVERRIDE_MAX_BYTES)}\n`).ok).toBe(false);
    const many = Array.from(
      { length: OVERRIDE_MAX_NODES + 1 },
      (_, i) => `  - {id: n${i}, name: x}`,
    );
    expect(parseOverride(yaml("version: 1", "nodes:", ...many)).ok).toBe(false);
  });

  it("descarta solo las entradas que no cumplen el formato y dice cuál, sin citarla", () => {
    const parsed = accepted(
      yaml(
        "version: 1",
        "nodes:",
        "  - {id: ok, name: Bien, kind: backend}",
        "  - {id: '../fuera', name: x}", // id fuera de ID_PATTERN
        "  - {id: x, kind: servidor}", // tipo desconocido
        "  - {id: x, name: x, extra: CONTENIDO-CITADO}", // campo desconocido
        "  - {id: x}", // no cambia nada
        '  - {id: x, name: "a\\u0007b"}', // carácter de control
        '  - {id: x, name: "a\\u202Eb"}', // control de dirección
        '  - {id: x, name: "dos\\nlíneas"}', // salto de línea en el nombre
        "  - {id: x, url: 'javascript:alert(1)'}",
        "  - {id: x, url: 'https://usuario@example.com'}", // credenciales en la URL
        "  - {id: x, url: 'https://ex ample.com'}",
        "  - {id: x, parentId: x}",
        "  - {id: x, tech: [{name: ' React'}]}",
        "  - {id: x, tech: [{name: React, version: 'git+https://x'}]}",
        "  - {id: system, name: Otro}", // el sistema solo admite tech y description
        "  - CONTENIDO-CITADO",
        "edges:",
        "  - {from: a, to: a, kind: https}",
        "  - {from: a, to: b, kind: telepatia}",
        '  - {from: a, to: b, kind: https, label: "a\\tb"}',
        "hide: [system, '../x', 7]",
      ),
    );
    expect(parsed.nodes.map((n) => n.id)).toEqual(["ok"]);
    expect(parsed.edges).toEqual([]);
    expect(parsed.hide).toEqual([]);
    expect(parsed.problems).toHaveLength(21);
    expect(parsed.problems[0]).toBe("nodes[1] no cumple el formato; se ignora");
    expect(parsed.problems.join("\n")).not.toContain("CONTENIDO-CITADO");
  });

  it("descarta las entradas con forma de secreto en cualquier campo", () => {
    const parsed = accepted(
      yaml(
        "version: 1",
        "nodes:",
        `  - {id: x, description: 'token ${FAKE_SECRET}'}`,
        `  - {id: 'ext:${FAKE_SECRET}', name: x, kind: external}`,
        `  - {id: x, tech: [{name: '${FAKE_SECRET.slice(0, 40)}'}]}`,
        "edges:",
        `  - {from: a, to: b, kind: https, label: '${FAKE_SECRET}'}`,
        `hide: ['app:${FAKE_SECRET}']`,
      ),
    );
    expect(JSON.stringify(parsed)).not.toContain(FAKE_SECRET);
    expect(JSON.stringify(parsed)).not.toContain(FAKE_SECRET.slice(0, 40));
    expect(parsed.problems).toEqual([
      "nodes[0] parece contener un secreto; se ignora",
      "nodes[1] parece contener un secreto; se ignora",
      "nodes[2] parece contener un secreto; se ignora",
      "edges[0] parece contener un secreto; se ignora",
      "hide[0] no es un id válido; se ignora",
    ]);
  });

  it("con ids repetidos gana la última entrada y lo avisa", () => {
    const parsed = accepted(
      yaml("version: 1", "nodes:", "  - {id: x, name: A}", "  - {id: x, name: B}"),
    );
    expect(parsed.nodes).toEqual([{ id: "x", name: "B" }]);
    expect(parsed.problems).toEqual(["nodes[1] repite un id anterior; gana esta entrada"]);
  });

  it("no contamina prototipos con claves como __proto__", () => {
    const parsed = parseOverride(
      yaml("version: 1", "__proto__: {polluted: true}", "nodes: [{id: x, name: A, __proto__: {}}]"),
    );
    expect(parsed.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
