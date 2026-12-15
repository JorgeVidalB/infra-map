import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { ROOT_ID } from "../ids.ts";
import { DEFAULT_DETECTORS } from "./index.ts";
import { infraMapYamlDetector, OVERRIDE_PRIORITY } from "./infra-map-yaml.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-11T12:00:00Z");
const run = async (files: Record<string, string>, detectors = DEFAULT_DETECTORS) => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name: "demo", detectors });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};

const MONOREPO = {
  "package.json": JSON.stringify({ name: "mono", workspaces: ["apps/*", "packages/*"] }),
  "apps/api/package.json": JSON.stringify({ name: "api", dependencies: { express: "^4.21.0" } }),
  "apps/web/package.json": JSON.stringify({ name: "web", dependencies: { react: "^19.0.0" } }),
  "packages/legacy/package.json": JSON.stringify({ name: "legacy" }),
  "docker-compose.yml":
    "services:\n  api: {build: ./apps/api, depends_on: [db]}\n  db: {image: postgres:16}\n",
};

const OVERRIDE = [
  "version: 1",
  "nodes:",
  "  - id: app:apps/api",
  "    name: API de pedidos",
  "    kind: module",
  "    tech: [{name: TypeBox}]",
  "  - id: ext:stripe",
  "    name: Stripe",
  "    kind: external",
  "    url: https://stripe.com",
  "  - id: system",
  "    description: Tienda de ejemplo",
  "edges:",
  "  - {from: app:apps/api, to: ext:stripe, kind: https, label: pagos}",
  "  - {from: app:apps/web, to: app:apps/api, kind: https}",
  "hide: [app:packages/legacy]",
  "",
].join("\n");

describe("detector infra-map-yaml (tarea 3.6, ADR-019)", () => {
  it("está en los detectores por defecto con la prioridad del override", () => {
    expect(DEFAULT_DETECTORS).toContain(infraMapYamlDetector);
    expect(infraMapYamlDetector.priority).toBe(OVERRIDE_PRIORITY);
  });

  it("sin archivo no cambia nada", async () => {
    const without = await run(MONOREPO);
    const onlyAuto = DEFAULT_DETECTORS.filter((d) => d !== infraMapYamlDetector);
    const auto = await run(MONOREPO, onlyAuto);
    expect(without.graph).toEqual(auto.graph);
    expect(without.warnings).toEqual([]);
  });

  it("corrige, crea, une y oculta sobre lo que detectan los demás", async () => {
    const { graph, warnings } = await run({ ...MONOREPO, ".infra-map.yaml": OVERRIDE });
    expect(warnings).toEqual([]);
    const node = (id: string) => graph.nodes.find((n) => n.id === id);
    expect(node(ROOT_ID)?.description).toBe("Tienda de ejemplo");
    // El module del usuario pisa el backend que detectó package-json; las tecnologías se suman.
    expect(node("app:apps/api")).toMatchObject({ name: "API de pedidos", kind: "module" });
    expect(node("app:apps/api")?.tech?.map((t) => t.name)).toEqual(
      expect.arrayContaining(["Express", "NodeJS", "TypeBox"]),
    );
    expect(node("ext:stripe")).toMatchObject({
      kind: "external",
      url: "https://stripe.com",
      // Fuera del sistema, en el nivel 1 (C4, nota del 2026-12-15 en ADR-019).
      level: 1,
    });
    expect(node("app:packages/legacy")).toBeUndefined();
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: "app:apps/api", to: "ext:stripe", kind: "https", label: "pagos" },
        { from: "app:apps/api", to: "svc:db", kind: "sql", label: "depends_on" },
        { from: "app:apps/web", to: "app:apps/api", kind: "https" },
      ]),
    );
  });

  it("avisa de las entradas descartadas y de un .infra-map.yml que no se lee", async () => {
    const { graph, warnings } = await run({
      ...MONOREPO,
      ".infra-map.yml": "version: 1\nhide: [app:apps/web]\n",
      ".infra-map.yaml":
        "version: 1\nnodes:\n  - {id: app:apps/web, colour: red}\n  - {id: ext:x, name: X}\n",
    });
    expect(graph.nodes.some((n) => n.id === "app:apps/web")).toBe(true);
    expect(warnings).toEqual([
      {
        code: "detector-warning",
        message: "infra-map-yaml: no se lee; el nombre admitido es .infra-map.yaml",
        path: ".infra-map.yml",
      },
      {
        code: "detector-warning",
        message: "infra-map-yaml: nodes[0] no cumple el formato; se ignora",
        path: ".infra-map.yaml",
      },
      {
        code: "invalid-node",
        message: "infra-map-yaml: ext:x no existe y le falta kind o name",
      },
    ]);
  });

  it("ignora el archivo entero si no es válido, sin citar su contenido", async () => {
    const { graph, warnings } = await run({
      ...MONOREPO,
      ".infra-map.yaml": "version: 1\nCONTENIDO-CITADO: [\n",
    });
    expect(graph.nodes.some((n) => n.id === "app:packages/legacy")).toBe(true);
    expect(warnings).toEqual([
      {
        code: "detector-warning",
        message: "infra-map-yaml: se ignora: no es YAML válido",
        path: ".infra-map.yaml",
      },
    ]);
  });

  it("solo lee el archivo de la raíz", async () => {
    const { warnings, graph } = await run({
      ...MONOREPO,
      "apps/api/.infra-map.yaml": "version: 1\nhide: [app:apps/web]\n",
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes.some((n) => n.id === "app:apps/web")).toBe(true);
  });
});
