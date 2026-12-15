import { symlink } from "node:fs/promises";
import path from "node:path";
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, writeFiles, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { Diagnostics } from "../diagnostics.ts";
import { resolveLimits } from "../limits.ts";
import { RepoReader } from "../repo/reader.ts";
import { ROOT_ID } from "../ids.ts";
import {
  createDockerComposeDetector,
  dockerComposeDetector,
  isComposeFile,
} from "./docker-compose.ts";
import { packageJsonDetector } from "./package-json.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-10T12:00:00Z");
const run = async (files: Record<string, string>, detectors = [dockerComposeDetector]) => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name: "demo", detectors });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};

const COMPOSE = [
  "services:",
  "  api:",
  "    build: ./api",
  "    ports: ['8080:80']",
  "    depends_on: [db, cache, broker, mailer]",
  "  db:",
  "    image: postgres:16-alpine",
  "    ports: ['5432:5432']",
  "  cache:",
  "    image: redis:7",
  "  broker:",
  "    image: rabbitmq:3-management",
  "  mailer:",
  "    image: ghcr.io/acme/mailer:latest",
  "",
].join("\n");

describe("detector docker-compose (tarea 3.4, ADR-016)", () => {
  it("servicios como nodos, tipos por catálogo y aristas por protocolo", async () => {
    const { graph, warnings } = await run({ "docker-compose.yml": COMPOSE, "api/main.py": "" });
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name, n.tech, n.description])).toEqual([
      [ROOT_ID, "system", "demo", undefined, undefined],
      ["app:api", "backend", "api", undefined, "Puertos: 8080→80"],
      [
        "svc:broker",
        "database",
        "broker",
        [{ name: "RabbitMQ", version: "3-management" }],
        undefined,
      ],
      ["svc:cache", "database", "cache", [{ name: "Redis", version: "7" }], undefined],
      [
        "svc:db",
        "database",
        "db",
        [{ name: "Postgres", version: "16-alpine" }],
        "Puertos: 5432→5432",
      ],
      ["svc:mailer", "backend", "mailer", undefined, undefined],
    ]);
    expect(graph.edges).toEqual([
      { from: "app:api", to: "svc:broker", kind: "queue", label: "depends_on" },
      { from: "app:api", to: "svc:cache", kind: "depends", label: "depends_on" },
      { from: "app:api", to: "svc:db", kind: "sql", label: "depends_on" },
      { from: "app:api", to: "svc:mailer", kind: "depends", label: "depends_on" },
    ]);
    expect(graph.nodes.find((n) => n.id === "svc:db")?.location).toEqual({
      repo: "demo",
      path: "docker-compose.yml",
    });
  });

  it("se fusiona con el contenedor de package.json: nombre y tipo de package.json", async () => {
    const { graph } = await run(
      {
        "compose.yaml":
          "services:\n  web:\n    build: apps/web\n    ports: [3000]\n    depends_on: [db]\n  db:\n    image: postgres\n",
        "apps/web/package.json": JSON.stringify({
          name: "@demo/web",
          dependencies: { react: "^19.0.0" },
        }),
      },
      [dockerComposeDetector, packageJsonDetector],
    );
    const web = graph.nodes.find((n) => n.id === "app:apps/web");
    expect(web).toMatchObject({
      kind: "frontend",
      name: "@demo/web",
      description: "Puertos: 3000",
    });
    expect(graph.nodes.filter((n) => n.name === "web")).toEqual([]);
    expect(graph.edges).toEqual([
      { from: "app:apps/web", to: "svc:db", kind: "sql", label: "depends_on" },
    ]);
  });

  it("variantes: override suma puertos y dependencias; carpetas distintas no se mezclan", async () => {
    const { graph } = await run({
      "docker-compose.yml": "services:\n  db:\n    image: mysql:8\n",
      "docker-compose.override.yml": "services:\n  db:\n    ports: ['3306:3306']\n",
      "infra/compose.yaml": "services:\n  db:\n    image: mongo\n",
    });
    expect(graph.nodes.map((n) => [n.id, n.tech?.[0]?.name, n.description])).toEqual([
      [ROOT_ID, undefined, undefined],
      ["svc:db", "Mysql", "Puertos: 3306→3306"],
      ["svc:infra/db", "MongoDB", undefined],
    ]);
  });

  it("build fuera de la raíz, absoluto o inexistente: servicio propio, nunca app", async () => {
    const { graph } = await run({
      "compose.yaml": [
        "services:",
        "  a: {build: ../fuera}",
        "  b: {build: /etc}",
        "  c: {build: ./no-existe}",
        "  d: {build: '.'}",
        "",
      ].join("\n"),
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:.", "svc:a", "svc:b", "svc:c"]);
  });

  it("ignora composes en carpetas de pruebas, ejemplos u ocultas, y los no válidos", async () => {
    const { graph } = await run({
      "tests/docker-compose.yml": "services:\n  t: {image: postgres}\n",
      "examples/compose.yaml": "services:\n  e: {image: postgres}\n",
      ".devcontainer/docker-compose.yml": "services:\n  d: {image: postgres}\n",
      "docker-compose.yml": "services:\n  a: !!js/function 'x'\n",
      "compose.yaml.bak": "services:\n  b: {image: postgres}\n",
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });

  it("ignora las variantes de pruebas (nota 2026-12-11)", async () => {
    expect(isComposeFile("docker-compose.yml")).toBe(true);
    expect(isComposeFile("compose.override.yaml")).toBe(true);
    expect(isComposeFile("docker-compose.images.yml")).toBe(true);
    expect(isComposeFile("compose.latest.yml")).toBe(true);
    expect(isComposeFile("docker-compose.test.yml")).toBe(false);
    expect(isComposeFile("docker-compose.Tests.yml")).toBe(false);
    expect(isComposeFile("compose.e2e-local.yaml")).toBe(false);
    expect(isComposeFile("compose.ci.yml")).toBe(false);
    const { graph } = await run({
      "docker-compose.yml": "services:\n  db: {image: postgres:16}\n",
      "result/docker-compose.test.yml": "services:\n  db: {image: postgres:9.4}\n",
    });
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "svc:db"]);
  });

  it("dockerfile en una subcarpeta con manifiesto: la app es esa subcarpeta", async () => {
    const { graph } = await run({
      "compose.yaml": [
        "services:",
        "  backend:",
        "    build: {context: ., dockerfile: backend/Dockerfile}",
        "    ports: ['8000:8000']",
        "  worker:",
        "    build: {context: ., dockerfile: services/worker/docker/Dockerfile}",
        "  proxy:",
        "    build: {context: ., dockerfile: docker/proxy.Dockerfile}",
        "  web:",
        "    build: {context: ./web, dockerfile: ../backend/Dockerfile}",
        "  fixture:",
        "    build: {context: ., dockerfile: tests/app/Dockerfile}",
        "",
      ].join("\n"),
      "backend/pyproject.toml": '[project]\nname = "backend"\n',
      "services/worker/requirements.txt": "celery\n",
      "services/worker/docker/entrypoint.sh": "",
      "docker/proxy.conf": "",
      "web/package.json": "{}",
      "tests/app/package.json": "{}",
    });
    expect(graph.nodes.map((n) => [n.id, n.description])).toEqual([
      [ROOT_ID, undefined],
      // `docker/` sin manifiesto y `tests/` (no es una app): el servicio queda en el contexto.
      ["app:.", undefined],
      ["app:backend", "Puertos: 8000→8000"],
      // Sube desde `docker/` hasta la carpeta con requirements.txt.
      ["app:services/worker", undefined],
      // Un dockerfile fuera del contexto no cambia la app.
      ["app:web", undefined],
    ]);
  });

  it("publica el nombre de cada servicio como alias de host; los ambiguos no (ADR-028)", async () => {
    repo = await makeRepo({
      "docker-compose.yml": "services:\n  api:\n    build: ./api\n  db:\n    image: postgres:16\n",
      "api/package.json": '{"name":"api"}',
      "otro/compose.yaml": "services:\n  db:\n    image: mysql:8\n  Cache_1:\n    image: redis:7\n",
    });
    const reader = await RepoReader.open(repo.root, {
      limits: resolveLimits(),
      signal: new AbortController().signal,
      diagnostics: new Diagnostics(),
    });
    const result = await dockerComposeDetector.detect({
      repo: reader,
      source: "demo",
      signal: new AbortController().signal,
    });
    // `db` está en las dos carpetas con nodos distintos; `Cache_1` no es un host válido.
    expect(result.hostAliases).toEqual([{ host: "api", nodeId: "app:api" }]);
  });

  it("dependencias a servicios inexistentes o a sí mismo no generan aristas", async () => {
    const { graph } = await run({
      "compose.yaml":
        "services:\n  a:\n    image: node\n    depends_on: [a, fantasma]\n    links: ['a:alias']\n",
    });
    expect(graph.edges).toEqual([]);
  });

  it("no copia secretos ni lee un compose enlazado hacia fuera (ADR-009)", async () => {
    repo = await makeRepo({
      "compose.yaml": [
        "services:",
        "  api:",
        `    image: ghcr.io/acme/api:${FAKE_SECRET}`,
        `    environment: {TOKEN: ${FAKE_SECRET}}`,
        `    ports: ['${FAKE_SECRET}:80']`,
        "",
      ].join("\n"),
    });
    await writeFiles(repo.outside, {
      "compose.yaml": "services:\n  contenido-de-fuera: {image: redis}\n",
    });
    await writeFiles(repo.root, { "sub/README.md": "x" });
    await symlink(
      path.join(repo.outside, "compose.yaml"),
      path.join(repo.root, "sub/compose.yaml"),
    );
    const result = await analyze(repo.root, { now, detectors: [dockerComposeDetector] });
    const everything = JSON.stringify(result);
    expect(everything).not.toContain(FAKE_SECRET);
    expect(everything).not.toContain("contenido-de-fuera");
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "svc:api"]);
  });

  it("sin archivos compose no carga el catálogo", async () => {
    let loaded = false;
    const detector = createDockerComposeDetector(() => {
      loaded = true;
      return Promise.reject(new Error("no debería cargarse"));
    });
    repo = await makeRepo({ "package.json": "{}" });
    const { warnings } = await analyze(repo.root, { now, detectors: [detector] });
    expect(loaded).toBe(false);
    expect(warnings).toEqual([]);
  });
});
