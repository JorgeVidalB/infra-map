import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { editOverride, type MapEdit, MAX_EDITS } from "./edit.ts";
import { FAKE_SECRET } from "./fake-secret.ts";
import { parseOverride } from "./override.ts";

// Cambios en `.infra-map.yaml` (ADR-060). Cómo se lee el archivo se prueba en `override.test.ts`.

const FILE = `# Mapa de la tienda
version: 1

nodes:
  # La API principal
  - id: app:api
    name: API vieja # la llaman así
    tech: [{ name: TypeBox }]

  - id: ext:stripe
    name: Stripe
    kind: external

edges:
  - { from: app:api, to: ext:stripe, kind: https }

hide:
  - app:tooling
`;

function edited(current: string | undefined, ...edits: MapEdit[]): string {
  const result = editOverride(current, edits);
  if (!result.ok) throw new Error(result.reason);
  return result.text;
}

const reasonOf = (current: string | undefined, ...edits: MapEdit[]) => {
  const result = editOverride(current, edits);
  return result.ok ? undefined : result.reason;
};

describe("cambiar el archivo", () => {
  it("solo toca lo pedido y conserva comentarios, orden y formato", () => {
    const text = edited(
      FILE,
      { id: "app:api", name: " API de pedidos ", description: "Recibe los pedidos." },
      { id: "app:web", name: "Tienda" },
      { id: "app:docs", hide: true },
    );
    expect(text).toBe(
      FILE.replace(
        "- id: app:api\n    name: API vieja #",
        "- id: app:api\n    description: Recibe los pedidos.\n    name: API de pedidos #",
      )
        .replace("kind: external\n", "kind: external\n  - id: app:web\n    name: Tienda\n")
        .replace("- app:tooling\n", "- app:tooling\n  - app:docs\n"),
    );
  });

  it.each([undefined, "", "  \n"])("crea el archivo si no hay (%j)", (current) => {
    const text = edited(current, { id: "app:web", name: "Tienda" }, { id: "app:docs", hide: true });
    expect(text).toMatch(/^# Correcciones del mapa/);
    expect(parseOverride(text)).toStrictEqual({
      ok: true,
      nodes: [{ id: "app:web", name: "Tienda" }],
      edges: [],
      hide: ["app:docs"],
      problems: [],
    });
  });

  it("conserva las listas sin sangrar, los saltos de Windows y las líneas largas", () => {
    const long = `description: ${"palabra ".repeat(40).trim()}`;
    const plain = `version: 1\nnodes:\n- id: a\n  ${long}\n`;
    expect(edited(plain, { id: "a", name: "A" })).toBe(
      plain.replace("- id: a\n", "- id: a\n  name: A\n"),
    );
    const windows = plain.replaceAll("\n", "\r\n");
    expect(edited(windows, { id: "a", name: "A" })).toBe(
      windows.replace("- id: a\r\n", "- id: a\r\n  name: A\r\n"),
    );
  });

  it.each([
    "yes",
    "12",
    "null",
    "a: b",
    "# no",
    "- x",
    '"comillas"',
    "línea 1\n\n  línea 2",
    "{a}",
  ])("un texto que YAML podría leer de otra forma llega igual: %j", (description) => {
    const parsed = parseOverride(edited(FILE, { id: "app:api", description }));
    expect(parsed).toMatchObject({ nodes: [{ id: "app:api", description }, {}] });
  });

  it("si una pieza se repite, cambia la que vale", () => {
    const file = "version: 1\nnodes:\n  - id: a\n    name: Uno\n  - id: a\n    name: Dos\n";
    expect(edited(file, { id: "a", name: "Tres" })).toBe(file.replace("Dos", "Tres"));
  });

  it("cambia lo escrito en una línea y textos de varias líneas", () => {
    const file = "version: 1\nnodes: [{ id: a, name: X }]\nhide: []\n";
    expect(
      edited(
        file,
        { id: "a", description: "Uno, dos" },
        { id: "b", name: "B" },
        { id: "c", hide: true },
      ),
    ).toBe(
      'version: 1\nnodes: [{ id: a, description: "Uno, dos", name: X }, { id: b, name: B }]\nhide: [c]\n',
    );
    const block =
      "version: 1\nnodes:\n  - id: a\n    description: |\n      Uno\n      dos\n    name: X\n";
    expect(edited(block, { id: "a", description: "Tres" })).toBe(
      "version: 1\nnodes:\n  - id: a\n    description: Tres\n    name: X\n",
    );
  });

  it("funciona si falta el último salto de línea y añade las listas que faltan", () => {
    expect(edited("version: 1", { id: "a", hide: true })).toBe("version: 1\n\nhide:\n  - a\n");
    expect(edited("version: 1\nhide:\n  - a", { id: "b", hide: true })).toBe(
      "version: 1\nhide:\n  - a\n  - b\n",
    );
  });

  it("ocultar algo que ya lo estaba no cambia nada", () => {
    expect(edited(FILE, { id: "app:tooling", hide: true })).toBe(FILE);
  });

  it("sirve para el archivo de este repo sin cambiar nada más", () => {
    const own = readFileSync(new URL("../../../.infra-map.yaml", import.meta.url), "utf8");
    const text = edited(own, { id: "app:nueva", name: "Nueva" });
    expect(text.split("\n").filter((line) => !own.split("\n").includes(line))).toStrictEqual([
      "  - id: app:nueva",
      "    name: Nueva",
    ]);
  });
});

describe("lo que no se admite", () => {
  it.each<[string, MapEdit[]]>([
    ["ningún cambio", []],
    ["demasiados", Array.from({ length: MAX_EDITS + 1 }, (_, i) => ({ id: `n${i}`, name: "N" }))],
    [
      "una pieza dos veces",
      [
        { id: "a", name: "A" },
        { id: "a", hide: true },
      ],
    ],
    ["un cambio vacío", [{ id: "a" }]],
    ["un nombre en blanco", [{ id: "a", name: "  " }]],
    ["un nombre con saltos", [{ id: "a", name: "a\nb" }]],
    ["un nombre larguísimo", [{ id: "a", name: "a".repeat(201) }]],
    ["un texto que cambia de dirección", [{ id: "a", description: "a\u202Eb" }]],
    ["un secreto", [{ id: "a", description: `clave ${FAKE_SECRET}` }]],
    ["un id raro", [{ id: "a b", name: "A" }]],
    ["cambiar el nombre del sistema", [{ id: "system", name: "A" }]],
    ["ocultar el sistema", [{ id: "system", hide: true }]],
  ])("%s", (_name, edits) => {
    expect(reasonOf(FILE, ...edits)).toBe("invalid_edit");
  });

  it.each([
    ["no es YAML", "version: 1\nnodes: [\n"],
    ["usa un alias que no existe", "version: 1\nnodes: *nada\n"],
    ["otra versión", "version: 2\n"],
    ["una lista que no lo es", "version: 1\nnodes: 3\n"],
    ["la entrada está mal y se ignoraría", "version: 1\nnodes:\n  - { id: a, raro: 1 }\n"],
    [
      "el nombre lo comparte otra pieza",
      "version: 1\nnodes:\n  - { id: a, name: &x X }\n  - { id: b, name: *x }\n",
    ],
  ])("no cambia el archivo si %s", (_name, file) => {
    expect(reasonOf(file, { id: "a", name: "A" })).toBe("invalid_file");
  });
});
