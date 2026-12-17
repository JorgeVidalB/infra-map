import { validateGraph, type Graph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import { DEFAULT_DETECTORS } from "../../detect/index.ts";
import type { CodeLimits } from "../../limits.ts";
import type { Lens } from "../types.ts";
import { createCommunicationLens } from "./communication.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-15T12:00:00Z");

async function run(files: Record<string, string>, limits: Partial<CodeLimits> = {}) {
  repo = await makeRepo(files);
  const lenses = [createCommunicationLens({ limits })];
  const result = await analyze(repo.root, { now, name: "demo", lenses });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
}

function messages(graph: Graph, nodeId?: string): string[] {
  return graph.findings
    .filter((f) => f.lens === "communication" && (nodeId === undefined || f.nodeId === nodeId))
    .map((f) => f.message);
}

const GO_API = {
  "api/go.mod": [
    "module example.com/api",
    "",
    "go 1.23",
    "",
    "require (",
    "\tgithub.com/gin-gonic/gin v1.10.0",
    "\tgithub.com/go-resty/resty/v2 v2.16.0",
    "\tgithub.com/golang-jwt/jwt/v5 v5.2.1",
    ")",
    "",
  ].join("\n"),
};
const WEB = { "web/package.json": '{"name":"web","dependencies":{"react":"19.0.0"}}' };
const API = { "api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["fastapi"]\n' };

describe("lente de comunicación (tarea 5.2, ADR-028)", () => {
  it("JS/TS: fetch, axios, instancias de axios, URL base y WebSocket", async () => {
    const { graph } = await run({
      ...WEB,
      "web/src/http.ts": [
        'import axios from "axios";',
        'const api = axios.create({ baseURL: "https://api.acme.io/v1" });',
        "export const list = () => api.get(`/users/${id}/posts`);",
        'export const save = () => axios.post("/api/items", {});',
        'export const raw = () => axios("/api/raw");',
        "fetch(`${BASE}/health`);",
        'const ws = new WebSocket("wss://rt.acme.io/socket");',
        "",
      ].join("\n"),
      "web/src/View.tsx": 'export const V = () => <b onClick={() => fetch("/api/click")} />;\n',
      "web/src/legacy.js": 'const axios = require("axios");\naxios.delete("/api/old");\n',
    });
    expect(messages(graph, "app:web").toSorted()).toEqual(
      [
        "Llama a /api/click (fetch)",
        "Llama a /api/raw (axios)",
        "Llama a /health (fetch)",
        "Llama a DELETE /api/old (axios)",
        "Llama a GET /users/{}/posts (axios)",
        "Llama a POST /api/items (axios)",
        "URL base: https://api.acme.io/v1 (axios)",
        "WebSocket: wss://rt.acme.io/socket",
      ].toSorted(),
    );
    const finding = graph.findings.find((f) => f.message.startsWith("URL base"));
    expect(finding).toMatchObject({
      severity: "ok",
      ruleId: "communication/axios-base-url",
      location: { repo: "demo", path: "web/src/http.ts", line: 2 },
    });
  });

  it("Python: requests, httpx y aiohttp, con imports con alias y from", async () => {
    const { graph } = await run({
      ...API,
      "api/app/clients.py": [
        "import requests",
        "import httpx as hx",
        "from httpx import AsyncClient",
        "from aiohttp import ClientSession as Session",
        'requests.get("https://hooks.acme.io/in")',
        'hx.post(f"{BASE}/orders/{order_id}")',
        'client = AsyncClient(base_url="https://pay.acme.io")',
        'session = Session(base_url="http://inventory:9000")',
        "",
      ].join("\n"),
    });
    expect(messages(graph, "app:api").toSorted()).toEqual(
      [
        "Llama a GET https://hooks.acme.io/in (requests)",
        "Llama a POST /orders/{} (httpx)",
        "URL base: http://inventory:9000 (aiohttp)",
        "URL base: https://pay.acme.io (httpx)",
      ].toSorted(),
    );
  });

  it("solo cuentan llamadas reales: ni comentarios, ni cadenas, ni módulos sin importar", async () => {
    const { graph } = await run({
      ...WEB,
      ...API,
      "web/src/a.ts": [
        '// fetch("/api/comentario")',
        "const s = \"fetch('/api/cadena')\";",
        'axios.get("/api/sin-import");',
        'import fetch from "./mi-fetch";',
        'fetch("/api/tapado");',
        "fetch(url);",
        "",
      ].join("\n"),
      "api/a.py": '# requests.get("/x")\nrequests.get("/sin-import")\n',
    });
    expect(messages(graph)).toEqual([]);
  });

  it("salta tests, minificados y archivos fuera de un contenedor", async () => {
    const { graph, warnings } = await run({
      ...WEB,
      "web/src/a.test.ts": 'fetch("/api/test");\n',
      "web/tests/e2e.ts": 'fetch("/api/e2e");\n',
      "web/src/bundle.js": `fetch("/api/min");${" ".repeat(1200)}\n`,
      "scripts/deploy.ts": 'fetch("https://deploy.acme.io");\n',
      "web/src/ok.ts": 'fetch("/api/ok");\n',
    });
    expect(messages(graph)).toEqual(["Llama a /api/ok (fetch)"]);
    expect(warnings).toContainEqual(
      expect.objectContaining({ code: "code-skipped", path: "web/src/bundle.js" }),
    );
  });

  it("aristas: alias de docker-compose, externos con nodo y tipo por esquema", async () => {
    const { graph } = await run({
      ...WEB,
      ...API,
      "docker-compose.yml": "services:\n  backend:\n    build: ./api\n  web:\n    build: ./web\n",
      "web/src/a.ts": [
        'fetch("http://backend:8000/health");',
        'fetch("https://api.stripe.com/v1/charges");',
        'fetch("http://legacy.acme.io/x");',
        'new WebSocket("ws://backend:8000/ws");',
        'fetch("http://localhost:3000/x");',
        'fetch("https://api.example.com/x");',
        'fetch("http://web:3000/self");',
        "",
      ].join("\n"),
    });
    const edges = graph.edges.filter((e) => e.label !== "depends_on");
    expect(edges).toEqual([
      { from: "app:web", to: "app:api", kind: "http", label: "HTTP" },
      { from: "app:web", to: "app:api", kind: "websocket", label: "WS" },
      { from: "app:web", to: "external:api.stripe.com", kind: "https", label: "HTTPS" },
      { from: "app:web", to: "external:legacy.acme.io", kind: "http", label: "HTTP" },
    ]);
    expect(graph.nodes.filter((n) => n.kind === "external")).toEqual([
      {
        id: "external:api.stripe.com",
        level: 1,
        kind: "external",
        name: "api.stripe.com",
        url: "https://api.stripe.com",
      },
      {
        id: "external:legacy.acme.io",
        level: 1,
        kind: "external",
        name: "legacy.acme.io",
        url: "http://legacy.acme.io",
      },
    ]);
  });

  it("nunca deja pasar secretos al grafo", async () => {
    const { graph } = await run({
      ...WEB,
      "web/src/a.ts": [
        `fetch("https://u:${FAKE_SECRET}@api.acme.io/v1?token=${FAKE_SECRET}");`,
        `fetch("/hooks/${FAKE_SECRET}");`,
        `fetch(\`https://api.acme.io/v2?key=\${KEY}&t=${FAKE_SECRET}\`);`,
        "",
      ].join("\n"),
    });
    expect(JSON.stringify(graph)).not.toContain(FAKE_SECRET);
    expect(messages(graph).toSorted()).toEqual([
      "Llama a https://api.acme.io/v1 (fetch)",
      "Llama a https://api.acme.io/v2 (fetch)",
    ]);
  });

  it("límites: llamadas por archivo, hallazgos por nodo y nodos externos", async () => {
    const calls = Array.from({ length: 8 }, (_, i) => `fetch("https://s${i}.acme.io/x");`);
    const { graph, warnings, truncated } = await run(
      { ...WEB, "web/src/a.ts": `${calls.join("\n")}\n` },
      { maxMatchesPerFile: 6, maxFindingsPerNode: 4, maxExternalNodes: 2 },
    );
    expect(truncated).toBe(true);
    expect(messages(graph)).toHaveLength(4);
    expect(graph.nodes.filter((n) => n.kind === "external").map((n) => n.name)).toEqual([
      "s0.acme.io",
      "s1.acme.io",
    ]);
    expect(graph.edges.map((e) => e.to)).toEqual(["external:s0.acme.io", "external:s1.acme.io"]);
    expect(warnings.filter((w) => w.code === "code-limit")).toHaveLength(3);
  });

  it("límites: archivos, bytes por archivo y bytes en total", async () => {
    const files = {
      ...WEB,
      "web/src/a.ts": 'fetch("/a");\n',
      "web/src/b.ts": `fetch("/b");\n${"//\n".repeat(400)}`,
      "web/src/c.ts": 'fetch("/c");\n',
    };
    expect(messages((await run(files, { maxFiles: 2 })).graph)).toEqual([
      "Llama a /a (fetch)",
      "Llama a /b (fetch)",
    ]);
    await repo?.cleanup();
    expect(messages((await run(files, { maxFileBytes: 100 })).graph)).toEqual([
      "Llama a /a (fetch)",
      "Llama a /c (fetch)",
    ]);
    await repo?.cleanup();
    const result = await run(files, { maxTotalBytes: 200 });
    expect(messages(result.graph)).toEqual(["Llama a /a (fetch)"]);
    expect(result.truncated).toBe(true);
  });

  it("un archivo que tarda demasiado se salta con un aviso, sin citar su contenido", async () => {
    const { graph, warnings } = await run(
      { ...API, "api/big.py": `${"x = [\n".repeat(5000)}${"]\n".repeat(5000)}` },
      { fileTimeoutMs: 0 },
    );
    expect(messages(graph)).toEqual([]);
    expect(warnings).toContainEqual({
      code: "code-skipped",
      message: "no se pudo analizar (tiempo agotado)",
      path: "api/big.py",
    });
  });

  it("es determinista y una lente que falla no rompe el análisis", async () => {
    const files = { ...WEB, "web/src/a.ts": 'fetch("https://api.acme.io/x");\n' };
    const first = await run(files);
    await repo?.cleanup();
    const second = await run(files);
    expect(JSON.stringify(second.graph)).toBe(JSON.stringify(first.graph));

    const broken: Lens = {
      id: "rota",
      priority: 1,
      analyze: () => Promise.reject(new Error(`no citar ${FAKE_SECRET}`)),
    };
    await repo?.cleanup();
    repo = await makeRepo(files);
    const result = await analyze(repo.root, {
      now,
      name: "demo",
      detectors: DEFAULT_DETECTORS,
      lenses: [broken, createCommunicationLens()],
    });
    expect(result.warnings).toContainEqual({ code: "lens-failed", message: "rota falló (Error)" });
    expect(JSON.stringify(result)).not.toContain(FAKE_SECRET);
    expect(messages(result.graph)).toEqual(["Llama a https://api.acme.io/x (fetch)"]);
  });

  it("Go: net/http, NewRequest, alias de import y URL base de resty (ADR-039)", async () => {
    const { graph } = await run({
      ...GO_API,
      "api/internal/clients/clients.go": [
        "package clients",
        "",
        "import (",
        '\t"context"',
        '\th "net/http"',
        '\t"github.com/go-resty/resty/v2"',
        ")",
        "",
        "func Call(ctx context.Context) {",
        '\th.Get("https://graph.facebook.com/v20.0/me")',
        '\th.NewRequest("POST", "https://api.stripe.com/v1/charges", nil)',
        "\th.NewRequestWithContext(ctx, h.MethodGet, `https://storage.googleapis.com/files`, nil)",
        '\tresty.New().SetBaseURL("https://api.sendgrid.com")',
        "}",
        "",
      ].join("\n"),
      // Ni los tests, ni testdata, ni el código generado, ni un `Get` que no es de net/http.
      "api/internal/clients/clients_test.go":
        'package clients\nimport "net/http"\nfunc T() { http.Get("https://test.example/x") }\n',
      "api/testdata/x.go":
        'package x\nimport "net/http"\nfunc T() { http.Get("https://data.example/x") }\n',
      "api/gen/api.pb.go":
        '// Code generated by protoc-gen-go. DO NOT EDIT.\npackage gen\nimport "net/http"\nfunc T() { http.Get("https://gen.example/x") }\n',
      "api/other.go":
        'package main\nimport "example.com/http"\nfunc T() { http.Get("https://other.example/x") }\n',
    });
    expect(messages(graph, "app:api").toSorted()).toEqual([
      "Llama a GET https://graph.facebook.com/v20.0/me (net/http)",
      "Llama a https://api.stripe.com/v1/charges (net/http)",
      "Llama a https://storage.googleapis.com/files (net/http)",
      "URL base: https://api.sendgrid.com (resty)",
    ]);
    const externals = graph.nodes.filter((n) => n.kind === "external").map((n) => n.id);
    expect(externals.toSorted()).toEqual([
      "external:api.sendgrid.com",
      "external:api.stripe.com",
      "external:graph.facebook.com",
      "external:storage.googleapis.com",
    ]);
  });
});
