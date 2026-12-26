import { describe, expect, it } from "vitest";
import { readTemplates } from "../scripts/read-templates.ts";
import {
  isPieceFolder,
  isPieceName,
  isTemplateId,
  PLACEHOLDER,
  renderTemplate,
  TEMPLATE_IDS,
} from "./index.ts";
import generated from "./templates.generated.json" with { type: "json" };

describe("plantillas (ADR-062)", () => {
  it("el JSON está al día (si falla: pnpm --filter @infra-map/templates generate)", () => {
    expect(generated).toEqual(readTemplates());
    expect(Object.keys(generated).toSorted()).toEqual(TEMPLATE_IDS.toSorted());
  });

  it.each(TEMPLATE_IDS)("%s lleva el nombre de la pieza y ninguna ruta rara", (id) => {
    const files = renderTemplate(id, "panel-ventas");
    const paths = files.map((file) => file.path);
    expect(files.some((file) => file.text.includes("panel-ventas"))).toBe(true);
    expect(files.filter((file) => file.text.includes(PLACEHOLDER))).toEqual([]);
    expect(paths).toContain("README.md");
    expect(paths.filter((path) => !/^(?:[a-z]+\/)?\.?[A-Za-z][\w.-]*$/.test(path))).toEqual(
      id === "api-python" ? ["app/__init__.py"] : [],
    );
  });

  it("no crea nada con un nombre que no sirve", () => {
    expect(() => renderTemplate("api-go", "../otra")).toThrow("Nombre de pieza no válido");
  });
});

describe("isPieceName", () => {
  it.each(["panel", "api-pagos", "web2", "a", "a".repeat(40)])("acepta %s", (name) => {
    expect(isPieceName(name)).toBe(true);
  });

  it.each(
    [
      ["", "Panel", "2web", "-a", "a-", "a--b", "a_b", "a b", "a/b", "..", ".github", "ñandú"],
      ["a\n", 'a"', "a".repeat(41), "dist", "vendor", "react", "fastapi", "std", "con", "com1"],
    ].flat(),
  )("rechaza %j", (name) => {
    expect(isPieceName(name)).toBe(false);
  });
});

describe("isPieceFolder", () => {
  it.each(["", "apps", "apps/Internas", "src/my_app", "a.b"])("acepta %j", (folder) => {
    expect(isPieceFolder(folder)).toBe(true);
  });

  it.each(
    [
      ["/", "/apps", "apps/", "a//b", ".", "..", "apps/../b", ".github", "apps/.git", "a b"],
      ["a\\b", "a\n", "a.", "ñ", "dist", "apps/node_modules", "com1", "a".repeat(101)],
    ].flat(),
  )("rechaza %j", (folder) => {
    expect(isPieceFolder(folder)).toBe(false);
  });
});

it("solo reconoce sus plantillas", () => {
  expect(isTemplateId("web-react")).toBe(true);
  expect(isTemplateId("toString")).toBe(false);
});
