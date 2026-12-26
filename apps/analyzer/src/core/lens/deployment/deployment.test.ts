import { validateGraph, type Graph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import type { CodeLimits } from "../../limits.ts";
import { createDeploymentLens } from "./deployment.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-15T12:00:00Z");

async function run(files: Record<string, string>, limits: Partial<CodeLimits> = {}) {
  repo = await makeRepo(files);
  const lenses = [createDeploymentLens({ limits })];
  const result = await analyze(repo.root, { now, name: "demo", lenses });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
}

/** `nodo regla@ruta:línea severidad · mensaje` de cada hallazgo de despliegue, ordenados. */
function summary(graph: Graph): string[] {
  return graph.findings
    .filter((f) => f.lens === "deployment")
    .map((f) => {
      const where = f.location ? `@${f.location.path}:${f.location.line ?? ""}` : "";
      return `${f.nodeId} ${f.ruleId ?? ""}${where} ${f.severity} · ${f.message}`;
    })
    .toSorted();
}

const WEB = { "apps/web/package.json": '{"name":"web","dependencies":{"react":"19.0.0"}}' };
const API = { "apps/api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["fastapi"]\n' };

describe("lente de despliegue (tarea 5.5, ADR-031)", () => {
  it("Dockerfiles: imagen base del catálogo, etapas y avisos sobre su contenedor", async () => {
    const { graph } = await run({
      ...WEB,
      ...API,
      "apps/web/Dockerfile": [
        "FROM node:20-alpine AS build",
        "RUN npm ci && npm run build",
        "FROM nginx",
        "COPY --from=build /app/dist /usr/share/nginx/html",
        "",
      ].join("\n"),
      "apps/api/Dockerfile": [
        "FROM python:3.12-slim",
        "ADD https://example.com/tool.tgz /opt/",
        "RUN curl -fsSL https://example.com/i.sh | sh",
        "USER app",
        "",
      ].join("\n"),
      "apps/api/tests/Dockerfile": "FROM ubuntu\n",
      ".devcontainer/Dockerfile": "FROM ubuntu\n",
    });
    expect(summary(graph)).toEqual([
      "app:apps/api deployment/docker-add-url@apps/api/Dockerfile:2 warn · ADD descarga una URL sin verificarla: mejor RUN con checksum",
      "app:apps/api deployment/docker-pipe-shell@apps/api/Dockerfile:3 warn · Descarga y ejecuta un script sin verificarlo (curl | sh)",
      "app:apps/api deployment/dockerfile@apps/api/Dockerfile: ok · Dockerfile: imagen base Python 3.12-slim",
      "app:apps/web deployment/docker-root@apps/web/Dockerfile: warn · El contenedor corre como root (sin USER)",
      "app:apps/web deployment/docker-unpinned@apps/web/Dockerfile:3 warn · Imagen base sin versión fija (latest o sin etiqueta)",
      "app:apps/web deployment/dockerfile@apps/web/Dockerfile: ok · Dockerfile: imagen base Nginx · 2 etapas",
    ]);
  });

  it("workflows: resumen y avisos sobre el sistema; destinos con nodo cloud y arista deploy", async () => {
    const { graph } = await run({
      ...WEB,
      ".github/workflows/ci.yml": [
        "on: [push, pull_request_target]",
        "jobs:",
        "  deploy:",
        "    steps:",
        "      - uses: actions/checkout@v4",
        "      - uses: cloudflare/wrangler-action@v3",
        "        with: { workingDirectory: apps/web }",
        "      - run: aws s3 sync dist s3://bucket",
        "",
      ].join("\n"),
      ".github/workflows/notas.txt": "no es un workflow",
    });
    expect(summary(graph)).toEqual([
      "app:apps/web deployment/deploy@.github/workflows/ci.yml: ok · Despliega en Cloudflare",
      "system deployment/deploy@.github/workflows/ci.yml: ok · Despliega en AWS (AWS S3)",
      "system deployment/pull-request-target@.github/workflows/ci.yml:1 error · pull_request_target con checkout: puede ejecutar código de forks con secretos",
      "system deployment/unpinned-action@.github/workflows/ci.yml: warn · 1 acción de terceros sin fijar por SHA",
      "system deployment/workflow-permissions@.github/workflows/ci.yml: warn · Workflow sin permissions: el token tiene los permisos por defecto",
      "system deployment/workflow@.github/workflows/ci.yml: ok · GitHub Actions: 1 job (pull_request_target, push)",
    ]);
    const clouds = graph.nodes.filter((n) => n.kind === "cloud");
    expect(
      clouds.map((n) => `${n.id} ${n.name} nivel ${n.level} padre ${n.parentId ?? "-"}`),
    ).toEqual(["cloud:aws AWS nivel 1 padre -", "cloud:cloudflare Cloudflare nivel 1 padre -"]);
    const deploys = graph.edges.filter((e) => e.kind === "deploy");
    expect(deploys.map((e) => `${e.from}→${e.to}`).toSorted()).toEqual([
      "app:apps/web→cloud:cloudflare",
      "system→cloud:aws",
    ]);
  });

  it("el servicio concreto (Cloud Run, Pages) va como tecnología de la nube y en el hallazgo", async () => {
    const { graph } = await run({
      "api/go.mod": "module example.com/api\n\ngo 1.22\n",
      ...WEB,
      ".github/workflows/deploy.yml": [
        "on: push",
        "permissions: { contents: read }",
        "jobs:",
        "  api:",
        "    steps:",
        "      - run: gcloud run deploy api --source api --region us-central1",
        "  web:",
        "    steps:",
        "      - run: cd apps/web && npx wrangler pages deploy dist --project-name web",
        "",
      ].join("\n"),
    });
    const tech = (id: string) => graph.nodes.find((n) => n.id === id)?.tech?.map((t) => t.name);
    expect(tech("cloud:google-cloud")).toEqual(["Cloud Run"]);
    expect(tech("cloud:cloudflare")).toEqual(["Cloudflare Pages"]);
    expect(summary(graph).filter((line) => line.includes("Despliega"))).toEqual([
      "app:apps/web deployment/deploy@.github/workflows/deploy.yml: ok · Despliega en Cloudflare (Cloudflare Pages)",
      "system deployment/deploy@.github/workflows/deploy.yml: ok · Despliega en Google Cloud (Cloud Run)",
    ]);
  });

  it("pull_request_target sin checkout es un aviso, no un error", async () => {
    const { graph } = await run({
      ".github/workflows/etiquetas.yml": [
        "on: pull_request_target",
        "permissions: { pull-requests: write }",
        "jobs:",
        "  etiquetar:",
        "    steps:",
        "      - run: echo etiquetar",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toContain(
      "system deployment/pull-request-target@.github/workflows/etiquetas.yml:1 warn · Workflow con pull_request_target: corre con secretos ante PRs de forks",
    );
  });

  it("archivos de plataforma e IaC con sus proveedores conocidos", async () => {
    const { graph } = await run({
      ...WEB,
      "apps/web/fly.toml": 'app = "web"\n',
      "infra/main.tf": 'provider "aws" {\n  region = "eu-west-1"\n}\n',
      "infra/versions.tf": [
        "terraform {",
        "  required_providers {",
        '    cloudflare = { source = "cloudflare/cloudflare" }',
        "    raro = {",
        '      source = "acme/raro"',
        "    }",
        "  }",
        "}",
        "",
      ].join("\n"),
      "deploy/k8s/web.yaml": "kind: Deployment\n",
      "charts/web/Chart.yaml": "name: web\n",
    });
    expect(summary(graph)).toEqual([
      "app:apps/web deployment/platform-config@apps/web/fly.toml: ok · Configuración de despliegue en Fly.io",
      "system deployment/iac-helm ok · Helm: 1 archivo",
      "system deployment/iac-kubernetes ok · Kubernetes: 1 archivo",
      "system deployment/iac-terraform ok · Terraform: 2 archivos (AWS, Cloudflare)",
    ]);
    expect(graph.edges.filter((e) => e.kind === "deploy").map((e) => `${e.from}→${e.to}`)).toEqual([
      "app:apps/web→cloud:fly",
    ]);
  });

  it("para en el límite de archivos y marca el grafo como parcial", async () => {
    const { graph, warnings, truncated } = await run(
      {
        "a/Dockerfile": "FROM alpine:3\nUSER app\n",
        "b/Dockerfile": "FROM alpine:3\nUSER app\n",
      },
      { maxFiles: 1 },
    );
    expect(truncated).toBe(true);
    expect(warnings.some((w) => w.code === "code-limit")).toBe(true);
    expect(summary(graph)).toHaveLength(1);
  });

  it("nunca copia texto del repo: ni imágenes sin catalogar ni nombres de workflow", async () => {
    const { graph } = await run({
      Dockerfile: "FROM registro.interno/ghp_secreto:1.0\nUSER app\n",
      ".github/workflows/x.yml": "name: ghp_secreto\non: push\njobs:\n  a:\n    steps: []\n",
    });
    const text = JSON.stringify(graph.findings);
    expect(text.includes("ghp_secreto")).toBe(false);
    expect(text.includes("registro.interno")).toBe(false);
    expect(summary(graph)).toContain(
      "system deployment/dockerfile@Dockerfile: ok · Dockerfile: imagen base fuera de nuestro catálogo (no es un problema)",
    );
  });

  it("reconoce las imágenes mínimas de Google", async () => {
    const { graph } = await run({
      Dockerfile: "FROM gcr.io/distroless/static-debian13:nonroot@sha256:" + "a".repeat(64) + "\n",
    });
    expect(summary(graph)).toEqual([
      "system deployment/dockerfile@Dockerfile: ok · Dockerfile: imagen base mínima (distroless)",
    ]);
  });
});
