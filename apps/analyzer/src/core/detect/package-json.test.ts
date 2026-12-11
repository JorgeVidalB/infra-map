import { symlink } from "node:fs/promises";
import path from "node:path";
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, writeFiles, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { ROOT_ID } from "../ids.ts";
import { createPackageJsonDetector, packageJsonDetector } from "./package-json.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-10T12:00:00Z");
const run = async (files: Record<string, string>, name = "demo") => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name, detectors: [packageJsonDetector] });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};
const json = (value: unknown) => JSON.stringify(value);

describe("detector package-json", () => {
  it("repo de un solo paquete: un contenedor en la raíz con su stack", async () => {
    const { graph, warnings } = await run({
      "package.json": json({
        name: "api",
        dependencies: { fastify: "^5.6.0", pg: "^8.16.0" },
        devDependencies: { vitest: "^5.1.2", typescript: "workspace:*" },
        packageManager: "pnpm@12.26.0",
      }),
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes).toEqual([
      { id: ROOT_ID, level: 1, kind: "system", name: "demo" },
      {
        id: "app:.",
        parentId: ROOT_ID,
        level: 2,
        kind: "backend",
        name: "api",
        tech: [
          { name: "Fastify", version: "^5.6.0" },
          { name: "NodeJS" },
          // La versión de `pg` es la del driver, no la de Postgres (3.8, P2).
          { name: "Postgres" },
          { name: "Typescript" },
          { name: "Vitest", version: "^5.1.2" },
          { name: "pnpm", version: "12.26.0" },
        ],
        location: { repo: "demo", path: "./" },
      },
    ]);
  });

  it("raíz de workspace (D1): sus tecnologías van al sistema y cada paquete es un contenedor", async () => {
    const { graph } = await run({
      "package.json": json({ name: "mono", devDependencies: { turbo: "^2.11.0" } }),
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
      "apps/web/package.json": json({
        name: "@demo/web",
        dependencies: { react: "^19.1.0" },
      }),
      "apps/api/package.json": json({ dependencies: { express: "^5.0.0" } }),
      "packages/schema/package.json": json({
        name: "@demo/schema",
        dependencies: { typebox: "^1.4.7" },
        devDependencies: { react: "^19.1.0" },
      }),
    });
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name, n.level])).toEqual([
      [ROOT_ID, "system", "demo", 1],
      ["app:apps/api", "backend", "apps/api", 2],
      ["app:apps/web", "frontend", "@demo/web", 2],
      // D3: react solo en devDependencies no lo convierte en frontend.
      ["app:packages/schema", "module", "@demo/schema", 2],
    ]);
    expect(graph.nodes[0]?.tech).toEqual([
      { name: "NodeJS" },
      { name: "Turborepo", version: "^2.11.0" },
    ]);
    expect(graph.nodes.some((n) => n.id === "app:.")).toBe(false);
  });

  it("también reconoce workspaces de npm/yarn en el package.json", async () => {
    const { graph } = await run({
      "package.json": json({ workspaces: ["apps/*"] }),
      "apps/web/package.json": json({ dependencies: { vue: "^3.5.0" } }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:apps/web"]);
  });

  it("ignora manifiestos rotos y usa la carpeta si el nombre no es válido", async () => {
    const { graph } = await run({
      "a/package.json": "{ roto",
      "b/package.json": json({ name: "No Es Un Nombre NPM" }),
      "c/package.json": "[]",
    });
    expect(graph.nodes.map((n) => [n.id, n.name, n.kind])).toEqual([
      [ROOT_ID, "demo", "system"],
      ["app:b", "b", "module"],
    ]);
  });

  it("no copia versiones ni nombres que puedan llevar credenciales (D4, ADR-009)", async () => {
    const { graph } = await run({
      "package.json": json({
        name: `api-${FAKE_SECRET}`,
        dependencies: {
          express: `git+https://x:${FAKE_SECRET}@github.com/expressjs/express.git`,
          pg: `https://${FAKE_SECRET}@registry.example/pg.tgz`,
        },
        packageManager: `pnpm@https://${FAKE_SECRET}@example.com/pnpm.tgz`,
      }),
    });
    expect(JSON.stringify(graph)).not.toContain(FAKE_SECRET);
    expect(graph.nodes[1]?.tech).toEqual([
      { name: "Express" },
      { name: "NodeJS" },
      { name: "Postgres" },
      { name: "pnpm" },
    ]);
  });

  it("no lee un package.json que es symlink hacia fuera", async () => {
    repo = await makeRepo({});
    await writeFiles(repo.outside, {
      "package.json": json({ name: "fuera", dependencies: { react: "1" } }),
    });
    await symlink(path.join(repo.outside, "package.json"), path.join(repo.root, "package.json"));
    const { graph } = await analyze(repo.root, { now, detectors: [packageJsonDetector] });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });

  it("sin package.json no carga el catálogo ni emite nada", async () => {
    let loaded = false;
    const detector = createPackageJsonDetector(() => {
      loaded = true;
      return Promise.reject(new Error("no debería cargarse"));
    });
    repo = await makeRepo({ "README.md": "# hola" });
    const { graph, warnings } = await analyze(repo.root, { now, detectors: [detector] });
    expect(loaded).toBe(false);
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });
});

describe("detector package-json en monorepos (tarea 3.3, ADR-015)", () => {
  it("solo los miembros del workspace son contenedores (E1, E2)", async () => {
    const { graph } = await run({
      "package.json": json({ name: "mono" }),
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/**\n  - '!**/test/**'\n",
      "apps/web/package.json": json({ name: "@demo/web" }),
      "apps/web/test/fixture/package.json": json({ name: "fixture" }),
      "packages/ui/button/package.json": json({ name: "@demo/button" }),
      "packages/test/package.json": json({ name: "@demo/test-utils" }),
      "examples/basic/package.json": json({ name: "example" }),
      ".tools/eval/package.json": json({ name: "herramienta" }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([
      ROOT_ID,
      "app:apps/web",
      "app:packages/ui/button",
    ]);
  });

  it("workspaces de npm/yarn en forma de objeto", async () => {
    const { graph } = await run({
      "package.json": json({ workspaces: { packages: ["services/*"] } }),
      "services/api/package.json": json({ name: "api" }),
      "tools/script/package.json": json({ name: "script" }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:services/api"]);
  });

  it("aristas import entre paquetes internos por nombre (E4)", async () => {
    const { graph } = await run({
      "package.json": json({ workspaces: ["apps/*", "packages/*"] }),
      "apps/web/package.json": json({
        name: "@demo/web",
        dependencies: { "@demo/schema": "workspace:*", "@demo/ui": "^1.0.0", react: "^19.0.0" },
        devDependencies: { "@demo/config": "workspace:*" },
      }),
      "apps/api/package.json": json({
        name: "@demo/api",
        dependencies: { "@demo/schema": "workspace:^", "@demo/api": "workspace:*" },
      }),
      "packages/schema/package.json": json({ name: "@demo/schema" }),
      "packages/ui/package.json": json({ name: "@demo/ui" }),
      "packages/config/package.json": json({ name: "@demo/config" }),
    });
    expect(graph.edges).toEqual([
      { from: "app:apps/api", to: "app:packages/schema", kind: "import" },
      { from: "app:apps/web", to: "app:packages/schema", kind: "import" },
      { from: "app:apps/web", to: "app:packages/ui", kind: "import" },
    ]);
  });

  it("nombres repetidos entre paquetes no generan aristas (ambiguos)", async () => {
    const { graph } = await run({
      "package.json": json({ workspaces: ["*"] }),
      "a/package.json": json({ name: "dup" }),
      "b/package.json": json({ name: "dup" }),
      "c/package.json": json({ name: "c", dependencies: { dup: "workspace:*" } }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:a", "app:b", "app:c"]);
    expect(graph.edges).toEqual([]);
  });

  it("repo sin workspace: descarta pruebas, ejemplos, docs y carpetas ocultas (E3)", async () => {
    const { graph } = await run({
      "frontend/package.json": json({ name: "frontend", dependencies: { vue: "^3.5.0" } }),
      "backend/package.json": json({ name: "backend", dependencies: { koa: "^3.0.0" } }),
      "backend/tests/fixtures/package.json": json({ name: "fixture" }),
      "docs/package.json": json({ name: "docs" }),
      "examples/demo/package.json": json({ name: "demo" }),
      ".github/actions/x/package.json": json({ name: "action" }),
    });
    expect(graph.nodes.map((n) => [n.id, n.kind])).toEqual([
      [ROOT_ID, "system"],
      ["app:backend", "backend"],
      ["app:frontend", "frontend"],
    ]);
  });

  it("pnpm-workspace.yaml ilegible: la raíz sigue siendo el sistema y se usa la heurística", async () => {
    const { graph } = await run({
      "package.json": json({ name: "mono", dependencies: { express: "^5.0.0" } }),
      "pnpm-workspace.yaml": "packages: !!js/function 'x'\n",
      "apps/web/package.json": json({ name: "web" }),
      "apps/web/test/package.json": json({ name: "test" }),
    });
    expect(graph.nodes.map((n) => [n.id, n.kind])).toEqual([
      [ROOT_ID, "system"],
      ["app:apps/web", "module"],
    ]);
    expect(graph.nodes[0]?.tech).toContainEqual({ name: "Express", version: "^5.0.0" });
  });

  it("paquetes de configuración: no son contenedores (nota 2026-12-11)", async () => {
    const { graph } = await run({
      "package.json": json({ name: "mono", devDependencies: { "@acme/prettier-config": "*" } }),
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n  - tooling/*\n",
      "apps/web/package.json": json({
        name: "@acme/web",
        dependencies: { "@acme/ui": "workspace:*", "@acme/shared-config": "workspace:*" },
        devDependencies: { "@acme/eslint": "workspace:*", "@acme/test-utils": "workspace:*" },
      }),
      // Por uso: solo se usan en desarrollo.
      "packages/eslint/package.json": json({ name: "@acme/eslint" }),
      "packages/test-utils/package.json": json({ name: "@acme/test-utils" }),
      // Por convención: carpeta tooling/ o nombre *-config / tsconfig.
      "tooling/github/package.json": json({ name: "@acme/github" }),
      "packages/tsconfig/package.json": json({ name: "@acme/tsconfig" }),
      "tooling/prettier/package.json": json({ name: "@acme/prettier-config" }),
      // Se quedan: se usa en ejecución, o tiene interfaz aunque esté en tooling/.
      "packages/shared-config/package.json": json({ name: "@acme/shared-config" }),
      "packages/ui/package.json": json({ name: "@acme/ui", dependencies: { react: "^19.0.0" } }),
      "tooling/storybook/package.json": json({
        name: "@acme/storybook",
        dependencies: { react: "^19.0.0" },
      }),
      // Sin uso ni convención: una librería normal.
      "packages/utils/package.json": json({ name: "@acme/utils" }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([
      ROOT_ID,
      "app:apps/web",
      "app:packages/shared-config",
      "app:packages/ui",
      "app:packages/utils",
      "app:tooling/storybook",
    ]);
  });

  it("sin workspace no se ocultan paquetes de configuración", async () => {
    const { graph } = await run({
      "web/package.json": json({ name: "web", devDependencies: { "eslint-config": "*" } }),
      "config/package.json": json({ name: "eslint-config" }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:config", "app:web"]);
  });

  it("linters y lenguaje solo de desarrollo van al sistema en un workspace", async () => {
    const { graph } = await run({
      "package.json": json({ workspaces: ["apps/*"], devDependencies: { turbo: "^2.0.0" } }),
      "apps/web/package.json": json({
        name: "web",
        dependencies: { react: "^19.0.0" },
        devDependencies: {
          typescript: "^5.9.0",
          eslint: "^9.0.0",
          prettier: "^3.0.0",
          vite: "^7.0.0",
          vitest: "^3.0.0",
        },
      }),
      "apps/lint-server/package.json": json({
        name: "lint-server",
        dependencies: { eslint: "^9.0.0", express: "^5.0.0" },
        devDependencies: { eslint: "^9.0.0", typescript: "^5.9.0" },
      }),
    });
    const names = (id: string) => graph.nodes.find((n) => n.id === id)?.tech?.map((t) => t.name);
    expect(names(ROOT_ID)).toEqual(["Eslint", "NodeJS", "Prettier", "Turborepo", "Typescript"]);
    expect(names("app:apps/web")).toEqual(["NodeJS", "React", "Vite", "Vitest"]);
    // En ejecución se queda en el contenedor.
    expect(names("app:apps/lint-server")).toEqual(["Eslint", "Express", "NodeJS"]);
  });

  it("repo de un solo paquete: linters y lenguaje se quedan en su contenedor", async () => {
    const { graph } = await run({
      "package.json": json({ name: "api", devDependencies: { typescript: "^5.9.0" } }),
    });
    expect(graph.nodes.find((n) => n.id === "app:.")?.tech).toContainEqual({
      name: "Typescript",
      version: "^5.9.0",
    });
  });

  it("pnpm-workspace.yaml sin packages: solo la raíz", async () => {
    const { graph } = await run({
      "package.json": json({ name: "mono" }),
      "pnpm-workspace.yaml": "onlyBuiltDependencies: []\n",
      "apps/web/package.json": json({ name: "web" }),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });
});
