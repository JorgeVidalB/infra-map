import { symlink } from "node:fs/promises";
import path from "node:path";
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, writeFiles, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { ROOT_ID } from "../ids.ts";
import { dockerComposeDetector } from "./docker-compose.ts";
import { packageJsonDetector } from "./package-json.ts";
import { createPythonDetector, pythonDetector } from "./python.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-10T12:00:00Z");
const run = async (files: Record<string, string>, detectors = [pythonDetector]) => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name: "demo", detectors });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};
const node = (graph: { nodes: { id: string }[] }, id: string) =>
  graph.nodes.find((n) => n.id === id);

describe("detector python (tarea 3.5, ADR-017)", () => {
  it("Django con requirements y settings: backend con BD y caché de settings.py", async () => {
    const { graph, warnings } = await run({
      "requirements.txt": "Django==5.0.1\npsycopg2-binary==2.9.9\ndjango-redis\n",
      "requirements-dev.txt": "pytest==8.0\n",
      "manage.py": "",
      "config/settings.py": [
        `SECRET_KEY = "${FAKE_SECRET}"`,
        `DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "PASSWORD": "${FAKE_SECRET}"}}`,
        "# 'django.db.backends.mysql'",
        "",
      ].join("\n"),
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name, n.location?.path])).toEqual([
      [ROOT_ID, "system", "demo", undefined],
      ["app:.", "backend", "demo", "./"],
    ]);
    // La versión del driver no se copia como versión de PostgreSQL.
    expect(node(graph, "app:.")).toMatchObject({
      tech: [
        { name: "Django", version: "==5.0.1" },
        { name: "Postgres" },
        { name: "Python" },
        { name: "Redis" },
      ],
    });
    expect(JSON.stringify(graph)).not.toContain(FAKE_SECRET);
  });

  it("settings.py sin requirements: comentado, en tests o sin app por encima no cuenta", async () => {
    const { graph } = await run({
      "api/requirements.txt": "flask\n",
      "api/tests/settings.py": "E = 'django.db.backends.mysql'\n",
      "otro/settings.py": "E = 'django.db.backends.sqlite3'\n",
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:api"]);
    expect(node(graph, "app:api")).toMatchObject({
      kind: "backend",
      tech: [{ name: "Flask" }, { name: "Python" }],
    });
  });

  it("settings/ de Django y requirements/ pertenecen a la app de la carpeta padre", async () => {
    const { graph } = await run({
      "backend/requirements/base.txt": "django>=4.2\n",
      "backend/requirements/local.txt": "-r base.txt\ndjango-debug-toolbar\npytest\n",
      "backend/config/settings/base.py":
        "C = {'BACKEND': 'django.core.cache.backends.memcached.X'}\n",
      "backend/config/settings/production.py": 'E = "django.db.backends.mysql"\n',
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:backend"]);
    expect(node(graph, "app:backend")).toMatchObject({
      kind: "backend",
      name: "backend",
      tech: [
        { name: "Django", version: ">=4.2" },
        { name: "Memcached" },
        { name: "Mysql" },
        { name: "Python" },
      ],
    });
  });

  it("pyproject: nombre, FastAPI, gestor (Poetry o uv) y dependencias de desarrollo", async () => {
    const { graph } = await run({
      "api/pyproject.toml": [
        "[tool.poetry]",
        'name = "demo-api"',
        "[tool.poetry.dependencies]",
        'python = "^3.12"',
        'fastapi = "^0.110"',
        "[tool.poetry.group.dev.dependencies]",
        'Django = "^5"',
        "",
      ].join("\n"),
      "worker/pyproject.toml": '[project]\nname = "worker"\ndependencies = ["celery>=5"]\n',
      "worker/uv.lock": "",
      "lib/pyproject.toml": '[project]\nname = "lib"\n',
    });
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name])).toEqual([
      [ROOT_ID, "system", "demo"],
      ["app:api", "backend", "demo-api"],
      ["app:lib", "module", "lib"],
      ["app:worker", "backend", "worker"],
    ]);
    // Django solo es de desarrollo: aporta tecnología, pero no decide el tipo.
    expect(node(graph, "app:api")).toMatchObject({
      tech: [
        { name: "Django", version: "^5" },
        { name: "FastAPI", version: "^0.110" },
        { name: "Poetry" },
        { name: "Python" },
      ],
    });
    expect(node(graph, "app:worker")).toMatchObject({
      // Celery es `queue` en el catálogo: su versión no se copia (3.8, P3; pérdida aceptada).
      tech: [{ name: "Celery" }, { name: "Python" }, { name: "uv" }],
    });
  });

  it("pyproject solo de herramientas, TOML no válido o carpetas de pruebas: sin nodo", async () => {
    const { graph } = await run({
      "pyproject.toml": "[tool.ruff]\nline-length = 100\n",
      "roto/pyproject.toml": "[project\nname=",
      "tests/fixtures/app/requirements.txt": "django\n",
      "docs/requirements.txt": "mkdocs\n",
      ".venv/requirements.txt": "django\n",
      "requirements.in": "django\n",
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });

  it("raíz de un workspace de uv sin [project]: tecnologías al sistema, sin app:. (D1)", async () => {
    const { graph } = await run({
      "pyproject.toml": [
        "[dependency-groups]",
        'dev = ["sentry-sdk>=2"]',
        "[tool.uv.workspace]",
        'members = ["backend"]',
        "",
      ].join("\n"),
      "uv.lock": "",
      "backend/pyproject.toml": '[project]\nname = "backend"\ndependencies = ["fastapi"]\n',
      "backend/settings.py": "",
    });
    expect(graph.nodes.map((n) => [n.id, n.kind])).toEqual([
      [ROOT_ID, "system"],
      ["app:backend", "backend"],
    ]);
    expect(node(graph, ROOT_ID)).toMatchObject({
      tech: [{ name: "Python" }, { name: "Sentry" }, { name: "uv" }],
    });
  });

  it("raíz de un workspace de uv con [project]: es una app (miembro del workspace)", async () => {
    const { graph } = await run({
      "pyproject.toml": [
        "[project]",
        'name = "mono"',
        'dependencies = ["flask"]',
        "[tool.uv.workspace]",
        'members = ["libs/*"]',
        "",
      ].join("\n"),
    });
    expect(graph.nodes.map((n) => [n.id, n.kind])).toEqual([
      [ROOT_ID, "system"],
      ["app:.", "backend"],
    ]);
  });

  it("sin manifiestos no carga el catálogo", async () => {
    let loads = 0;
    const detector = createPythonDetector(() => {
      loads++;
      return Promise.reject(new Error("no debería cargarse"));
    });
    const { warnings } = await run({ "settings.py": "x = 1\n", "a.py": "" }, [detector]);
    expect(loads).toBe(0);
    expect(warnings).toEqual([]);
  });

  it("se fusiona con el build de compose y con package.json (tipo concreto, G6)", async () => {
    const { graph } = await run(
      {
        "docker-compose.yml": [
          "services:",
          "  web:",
          "    build: .",
          "    depends_on: [db]",
          "  worker:",
          "    build: ./worker",
          "  db:",
          "    image: postgres:16",
          "",
        ].join("\n"),
        "requirements.txt": "django\n",
        "package.json": JSON.stringify({ name: "site-assets", devDependencies: { vite: "^8" } }),
        "worker/requirements.txt": "celery\nredis\n",
      },
      [dockerComposeDetector, packageJsonDetector, pythonDetector],
    );
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name])).toEqual([
      [ROOT_ID, "system", "demo"],
      ["app:.", "backend", "site-assets"],
      ["app:worker", "backend", "worker"],
      ["svc:db", "database", "db"],
    ]);
    expect(node(graph, "app:worker")).toMatchObject({
      tech: [{ name: "Celery" }, { name: "Python" }, { name: "Redis" }],
    });
    expect(graph.edges).toEqual([
      { from: "app:.", to: "svc:db", kind: "sql", label: "depends_on" },
    ]);
  });

  it("no copia secretos ni lee manifiestos enlazados hacia fuera (ADR-009)", async () => {
    repo = await makeRepo({
      "requirements.txt": [
        `--index-url https://user:${FAKE_SECRET}@pypi.example/simple`,
        `-e git+https://${FAKE_SECRET}@github.com/x/y.git#egg=y`,
        `privado @ https://${FAKE_SECRET}@example.com/p.whl`,
        `flask==${FAKE_SECRET}`,
        `${FAKE_SECRET}==1.0`,
        "",
      ].join("\n"),
      "pyproject.toml": [
        "[project]",
        `name = "${FAKE_SECRET}"`,
        "[[tool.poetry.source]]",
        `url = "https://u:${FAKE_SECRET}@pypi.example/simple"`,
        "",
      ].join("\n"),
      "app/README.md": "",
    });
    await writeFiles(repo.outside, {
      "requirements.txt": "contenido-de-fuera\n",
      "settings.py": "E = 'django.db.backends.mysql'\n",
    });
    await symlink(
      path.join(repo.outside, "requirements.txt"),
      path.join(repo.root, "app/requirements.txt"),
    );
    await symlink(path.join(repo.outside, "settings.py"), path.join(repo.root, "settings.py"));

    const result = await analyze(repo.root, { now, name: "demo", detectors: [pythonDetector] });
    const everything = JSON.stringify(result);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(everything).not.toContain(FAKE_SECRET);
    expect(everything).not.toContain("contenido-de-fuera");
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:."]);
    expect(node(result.graph, "app:.")).toMatchObject({
      name: "demo",
      tech: [{ name: "Flask" }, { name: "Poetry" }, { name: "Python" }],
    });
  });
});
