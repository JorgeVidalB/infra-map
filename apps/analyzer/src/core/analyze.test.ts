import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import { DEFAULT_LENSES } from "./lens/index.ts";
import { symlink } from "node:fs/promises";
import path from "node:path";
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, writeFiles, type TempRepo } from "../test/fixtures.ts";
import { analyze } from "./analyze.ts";
import { DEFAULT_DETECTORS } from "./detect/index.ts";
import type { Detector } from "./detect/types.ts";
import { makeId, ROOT_ID } from "./ids.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-04T12:00:00Z");

/** Detector de prueba: un contenedor por cada `package.json` de una subcarpeta. */
const packages: Detector = {
  id: "test-packages",
  priority: 0,
  async detect({ repo: reader, source }) {
    const nodes = [];
    for (const file of reader.filesNamed("package.json")) {
      if (file.dir === "") continue;
      // oxlint-disable-next-line no-await-in-loop -- los detectores leen en serie
      const read = await reader.readText(file.path);
      if (!read.ok) continue;
      let name = file.dir;
      try {
        const json: unknown = JSON.parse(read.text);
        if (json && typeof json === "object" && "name" in json && typeof json.name === "string") {
          name = json.name;
        }
      } catch {
        // JSON no válido: se usa el nombre de la carpeta.
      }
      nodes.push({
        id: makeId("app", file.dir),
        kind: "backend" as const,
        name,
        location: { repo: source, path: `${file.dir}/` },
      });
    }
    return { nodes };
  },
};

describe("analyze", () => {
  it("sin detectores devuelve un grafo válido con el nodo sistema", async () => {
    repo = await makeRepo({ "README.md": "# hola" });
    const { graph, warnings, truncated } = await analyze(repo.root, { now });
    expect(validateGraph(graph).ok).toBe(true);
    expect(graph.project).toEqual({ id: "repo", name: "repo" });
    expect(graph.nodes).toEqual([{ id: ROOT_ID, level: 1, kind: "system", name: "repo" }]);
    expect(graph.analysis.generatedAt).toBe("2026-12-04T12:00:00.000Z");
    expect(warnings).toEqual([]);
    expect(truncated).toBe(false);
  });

  it("combina lo que emiten los detectores", async () => {
    repo = await makeRepo({
      "package.json": "{}",
      "apps/web/package.json": '{"name": "@demo/web"}',
      "apps/api/package.json": "{ roto",
    });
    const { graph } = await analyze(repo.root, { now, name: "Demo", detectors: [packages] });
    expect(validateGraph(graph).ok).toBe(true);
    expect(graph.nodes.map((n) => [n.id, n.name, n.level])).toEqual([
      [ROOT_ID, "Demo", 1],
      ["app:apps/api", "apps/api", 2],
      ["app:apps/web", "@demo/web", 2],
    ]);
  });

  it("apunta las reglas que se aplicaron, sin las de una lente que falla (ADR-070)", async () => {
    repo = await makeRepo({ "package.json": "{}" });
    const all = await analyze(repo.root, { now });
    expect(all.graph.analysis.rules).toEqual(ALERT_RULE_IDS.map(ruleMark));
    const lenses = DEFAULT_LENSES.map((lens) =>
      lens.id === "security"
        ? Object.assign(Object.create(lens) as typeof lens, {
            analyze: () => Promise.reject(new Error("x")),
          })
        : lens,
    );
    const { graph } = await analyze(repo.root, { now, lenses });
    expect(graph.analysis.rules).toContain("deployment/docker-root");
    expect(graph.analysis.rules?.some((rule) => rule.startsWith("security/"))).toBe(false);
  });

  it("es determinista: dos análisis del mismo repo dan el mismo JSON", async () => {
    repo = await makeRepo({
      "b/package.json": "{}",
      "a/package.json": "{}",
      "c/package.json": "{}",
    });
    const options = { now, detectors: [packages] };
    const first = JSON.stringify((await analyze(repo.root, options)).graph);
    const second = JSON.stringify((await analyze(repo.root, options)).graph);
    expect(second).toBe(first);
  });

  it("aísla un detector que falla y no copia su mensaje de error (puede citar el repo)", async () => {
    repo = await makeRepo({ "apps/web/package.json": "{}" });
    const broken: Detector = {
      id: "roto",
      priority: 0,
      detect: () => Promise.reject(new SyntaxError(`token inesperado en "${FAKE_SECRET}"`)),
    };
    const { graph, warnings } = await analyze(repo.root, { now, detectors: [broken, packages] });
    expect(graph.nodes.map((n) => n.id)).toContain("app:apps/web");
    expect(warnings).toEqual([{ code: "detector-failed", message: "roto falló (SyntaxError)" }]);
  });

  it("corta por tiempo: resultado parcial y válido aunque un detector se cuelgue", async () => {
    repo = await makeRepo({ "apps/web/package.json": "{}" });
    const hung: Detector = { id: "zz-colgado", priority: 0, detect: () => new Promise(() => {}) };
    const result = await analyze(repo.root, {
      now,
      detectors: [packages, hung],
      limits: { timeoutMs: 100 },
    });
    expect(result.truncated).toBe(true);
    expect(result.warnings.map((w) => w.code)).toEqual(["timeout"]);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(result.graph.nodes.map((n) => n.id)).toContain("app:apps/web");
  });

  it("propaga la cancelación externa", async () => {
    repo = await makeRepo({});
    const controller = new AbortController();
    controller.abort(new Error("cancelado"));
    await expect(analyze(repo.root, { signal: controller.signal })).rejects.toThrow("cancelado");
  });

  it("rechaza límites no válidos", async () => {
    repo = await makeRepo({});
    await expect(analyze(repo.root, { limits: { maxFiles: 0 } })).rejects.toThrow(RangeError);
  });
});

/**
 * Regresión de seguridad (ADR-009) sobre los detectores reales y las lentes por defecto
 * (ADR-028): crece sola a medida que se agregan a DEFAULT_DETECTORS y DEFAULT_LENSES. Un repo con secretos falsos, symlinks hacia fuera y
 * un archivo enorme nunca debe filtrar el secreto ni contenido de fuera de la raíz.
 */
describe("analyze con los detectores por defecto (ADR-009)", () => {
  it("no filtra secretos ni contenido de fuera de la raíz", async () => {
    repo = await makeRepo({
      ".env": `GITHUB_TOKEN=${FAKE_SECRET}\nDATABASE_URL=postgres://u:${FAKE_SECRET}@db/x\n`,
      ".env.example": "GITHUB_TOKEN=\n",
      "package.json": JSON.stringify({
        name: `demo-${FAKE_SECRET}`,
        description: FAKE_SECRET,
        dependencies: { pg: "8", express: `git+https://x:${FAKE_SECRET}@github.com/e/e.git` },
        devDependencies: { vitest: `https://${FAKE_SECRET}@registry.example/v.tgz` },
        packageManager: `pnpm@https://${FAKE_SECRET}@example.com/pnpm.tgz`,
      }),
      "config/settings.py": `SECRET_KEY = "${FAKE_SECRET}"\nDATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "PASSWORD": "${FAKE_SECRET}"}}\n`,
      "requirements.txt": [
        `--index-url https://user:${FAKE_SECRET}@pypi.example/simple`,
        `-e git+https://${FAKE_SECRET}@github.com/x/y.git#egg=y`,
        `privado @ https://${FAKE_SECRET}@example.com/p.whl`,
        `django==${FAKE_SECRET}`,
        "",
      ].join("\n"),
      "worker/pyproject.toml": [
        "[project]",
        `name = "worker-${FAKE_SECRET}"`,
        `dependencies = ["celery @ https://${FAKE_SECRET}@example.com/c.whl"]`,
        "[[tool.poetry.source]]",
        `url = "https://u:${FAKE_SECRET}@pypi.example/simple"`,
        "",
      ].join("\n"),
      "docker-compose.yml": [
        "services:",
        "  db:",
        "    image: postgres",
        "    environment:",
        `      POSTGRES_PASSWORD: ${FAKE_SECRET}`,
        "  api:",
        `    build: {context: ., dockerfile: '../../${FAKE_SECRET}/Dockerfile'}`,
        "",
      ].join("\n"),
      // Variante de pruebas: se ignora entera (nota 2026-12-11 en ADR-016).
      "docker-compose.test.yml": "services:\n  contenido-de-pruebas: {image: redis}\n",
      "grande.json": Buffer.alloc(3 * 1024 * 1024, 0x20),
      // Código que leen las lentes: secretos en URLs, rutas, credenciales y comentarios.
      "src/http.ts": [
        'import axios from "axios";',
        `const api = axios.create({ baseURL: "https://u:${FAKE_SECRET}@api.acme.io/v1" });`,
        `api.get("/hooks/${FAKE_SECRET}");`,
        `fetch(\`https://api.acme.io/x?token=${FAKE_SECRET}\`);`,
        `// fetch("https://${FAKE_SECRET}.acme.io")`,
        `new WebSocket("wss://${FAKE_SECRET}.acme.io/ws");`,
        "",
      ].join("\n"),
      "worker/tasks.py": `import requests\nrequests.post(f"https://hooks.acme.io/{x}/${FAKE_SECRET}")\n`,
    });
    await writeFiles(repo.outside, {
      id_rsa: "CONTENIDO-DE-FUERA",
      "requirements.txt": "contenido-de-fuera\n",
      "package.json": JSON.stringify({ name: "contenido-de-fuera", dependencies: { react: "1" } }),
    });
    await symlink(path.join(repo.outside, "id_rsa"), path.join(repo.root, "id_rsa"));
    await writeFiles(repo.root, { "apps/web/README.md": "web" });
    await symlink(
      path.join(repo.outside, "package.json"),
      path.join(repo.root, "apps/web/package.json"),
    );

    await writeFiles(repo.root, { "apps/api/README.md": "api" });
    await symlink(
      path.join(repo.outside, "requirements.txt"),
      path.join(repo.root, "apps/api/requirements.txt"),
    );

    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS });
    const everything = JSON.stringify(result);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(everything).not.toContain(FAKE_SECRET);
    expect(everything).not.toContain("CONTENIDO-DE-FUERA");
    expect(everything).not.toContain("contenido-de-fuera");
    expect(everything).not.toContain("contenido-de-pruebas");
    // Los detectores sí corrieron: el package.json de la raíz produjo su contenedor. El `api` del
    // compose, con un `dockerfile` que sale de la raíz, sigue siendo la raíz.
    expect(result.graph.nodes.find((n) => n.id === "app:.")?.kind).toBe("backend");
    expect(result.graph.nodes.some((n) => n.id === "app:apps/web")).toBe(false);
    // El docker-compose.yml produjo su servicio, sin copiar POSTGRES_PASSWORD.
    expect(result.graph.nodes.find((n) => n.id === "svc:db")?.kind).toBe("database");
    // El detector python corrió: Django y PostgreSQL (de settings.py) en la raíz, el worker sin
    // nombre (no es válido) y sin el requirements.txt enlazado hacia fuera.
    const names = (id: string) =>
      result.graph.nodes.find((n) => n.id === id)?.tech?.map((t) => t.name);
    expect(names("app:.")).toEqual(expect.arrayContaining(["Django", "Postgres", "Python"]));
    expect(result.graph.nodes.find((n) => n.id === "app:worker")?.name).toBe("worker");
    expect(names("app:worker")).toEqual(["Celery", "Poetry", "Python"]);
    expect(result.graph.nodes.some((n) => n.id === "app:apps/api")).toBe(false);
    // La lente de comunicación corrió: lo seguro pasa, sin credenciales ni query string.
    const communication = result.graph.findings
      .filter((f) => f.lens === "communication")
      .map((f) => f.message);
    expect(communication.toSorted()).toEqual([
      "Llama a https://api.acme.io/x (fetch)",
      "URL base: https://api.acme.io/v1 (axios)",
    ]);
  });

  it("monorepo hostil: YAML con secreto, patrones que cuelgan globs y miembro enlazado fuera", async () => {
    const hostile = `${"*a".repeat(4)}b`;
    repo = await makeRepo({
      "package.json": JSON.stringify({ name: "mono" }),
      "pnpm-workspace.yaml": [
        `# token: ${FAKE_SECRET}`,
        "packages:",
        "  - apps/*",
        ...Array.from({ length: 300 }, () => `  - '${hostile}'`),
        `  - '../${FAKE_SECRET}/*'`,
        "  - '{a,b}/*'",
        "",
      ].join("\n"),
      "apps/web/package.json": JSON.stringify({ name: "web" }),
    });
    await writeFiles(repo.outside, {
      "malo/package.json": JSON.stringify({ name: "contenido-de-fuera" }),
    });
    await symlink(path.join(repo.outside, "malo"), path.join(repo.root, "apps/malo"));

    const start = performance.now();
    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS });
    expect(performance.now() - start).toBeLessThan(10_000);
    const everything = JSON.stringify(result);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(everything).not.toContain(FAKE_SECRET);
    expect(everything).not.toContain("contenido-de-fuera");
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:apps/web"]);
  });

  it("nombres con forma de token en minúsculas: se usa la carpeta (3.8, P1)", async () => {
    const hex = ["deadbeef", "0123456789abcdef", "0123456789ab"].join("");
    repo = await makeRepo({
      "web/package.json": JSON.stringify({ name: hex }),
      "api/pyproject.toml": `[project]\nname = "api-${hex}"\ndependencies = ["fastapi"]\n`,
      "docker-compose.yml": `services:\n  ${FAKE_SECRET}: {image: redis}\n  ${hex}: {image: postgres}\n  web: {build: ./web, depends_on: [${hex}]}\n`,
    });
    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS });
    const everything = JSON.stringify(result);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(everything).not.toContain(hex);
    expect(everything).not.toContain(FAKE_SECRET);
    const name = (id: string) => result.graph.nodes.find((n) => n.id === id)?.name;
    expect(name("app:web")).toBe("web");
    expect(name("app:api")).toBe("api");
    expect(result.graph.nodes.some((n) => n.id.startsWith("svc:"))).toBe(false);
  });

  it("override hostil: secretos, ids que escapan, URLs peligrosas y archivo enlazado fuera", async () => {
    repo = await makeRepo({
      "package.json": JSON.stringify({ name: "demo" }),
      ".infra-map.yaml": [
        "version: 1",
        "nodes:",
        `  - {id: app:., description: 'token ${FAKE_SECRET}'}`,
        `  - {id: 'ext:${FAKE_SECRET}', name: x, kind: external}`,
        "  - {id: '../../etc/passwd', name: contenido-citado, kind: external}",
        "  - {id: ext:a, name: a, kind: external, url: 'javascript:contenido-citado()'}",
        `  - {id: ext:b, name: b, kind: external, url: 'https://u:${FAKE_SECRET}@x.dev'}`,
        '  - {id: ext:c, name: "a\\u202Econtenido-citado", kind: external}',
        "  - {id: ext:d, name: d, kind: external, script: contenido-citado}",
        "edges:",
        `  - {from: app:., to: ext:d, kind: https, label: '${FAKE_SECRET}'}`,
        `hide: ['app:${FAKE_SECRET}', system]`,
        "",
      ].join("\n"),
    });
    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS });
    const everything = JSON.stringify(result);
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(everything).not.toContain(FAKE_SECRET);
    expect(everything).not.toContain("contenido-citado");
    expect(everything).not.toContain("passwd");
    // Nada del override pasó: solo el sistema y la app de package.json.
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:."]);
    expect(result.graph.edges).toEqual([]);
  });

  it.each([
    ["tag de código", "version: 1\nnodes: !!js/function 'function () { return 1 }'\n"],
    [
      "bomba de alias",
      `version: 1\na: &a [x, x, x, x, x, x, x, x]\nb: &b [${"*a, ".repeat(60)}*a]\n`,
    ],
    ["demasiado grande", `version: 1\n# ${"x".repeat(300 * 1024)}\n`],
    ["varios documentos", "version: 1\n---\nversion: 1\nhide: [app:.]\n"],
  ])("override hostil ignorado entero: %s", async (_, text) => {
    repo = await makeRepo({
      "package.json": JSON.stringify({ name: "demo" }),
      ".infra-map.yaml": text,
    });
    // Sin lentes: la de seguridad también intentaría leer el override (y avisaría del tamaño).
    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS, lenses: [] });
    expect(validateGraph(result.graph).ok).toBe(true);
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:."]);
    expect(result.warnings.map((w) => w.code)).toEqual(["detector-warning"]);
    expect(JSON.stringify(result)).not.toContain("function");
  });

  it("no sigue un .infra-map.yaml enlazado fuera de la raíz", async () => {
    repo = await makeRepo({ "package.json": JSON.stringify({ name: "demo" }) });
    await writeFiles(repo.outside, {
      "override.yaml":
        "version: 1\nnodes: [{id: ext:fuera, name: contenido-de-fuera, kind: external}]\n",
    });
    await symlink(
      path.join(repo.outside, "override.yaml"),
      path.join(repo.root, ".infra-map.yaml"),
    );
    const result = await analyze(repo.root, { now, detectors: DEFAULT_DETECTORS });
    expect(JSON.stringify(result)).not.toContain("contenido-de-fuera");
    expect(result.graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:."]);
  });
});
