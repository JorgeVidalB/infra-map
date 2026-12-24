import { validateGraph, type Graph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import { loadStackAnalyserCatalog } from "../../tech/stack-analyser.ts";
import { DEPLOY_TARGETS } from "../deployment/rules.ts";
import { createFootprintsLens, serviceOf } from "./footprints.ts";
import { CLOUD_SLUGS, HOST_SUFFIXES, LOCAL_ENGINES, MAX_SERVICE_NODES } from "./rules.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-17T12:00:00Z");

async function run(files: Record<string, string>) {
  repo = await makeRepo(files);
  const lenses = [createFootprintsLens()];
  const result = await analyze(repo.root, { now, name: "demo", lenses });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
}

/** `tipo id [tecnologías]` de cada nodo del nivel 1 que no es el sistema. */
function services(graph: Graph): string[] {
  return graph.nodes
    .filter((n) => n.level === 1 && n.kind !== "system")
    .map((n) => `${n.kind} ${n.id} [${(n.tech ?? []).map((t) => t.name).join(", ")}]`);
}

/** `nodo regla@ruta:línea · mensaje` de cada hallazgo de huellas. */
function findings(graph: Graph): string[] {
  return graph.findings
    .filter((f) => f.ruleId?.startsWith("footprints/") === true)
    .map((f) => {
      const where = f.location ? `@${f.location.path}:${f.location.line ?? ""}` : "";
      return `${f.nodeId} ${f.ruleId ?? ""}${where} · ${f.message}`;
    })
    .toSorted();
}

function edges(graph: Graph): string[] {
  return graph.edges.filter((e) => e.kind === "depends").map((e) => `${e.from} → ${e.to}`);
}

const GO_API = {
  "api/go.mod": [
    "module example.com/acme/api",
    "",
    "go 1.23",
    "",
    "require (",
    "\tgithub.com/gin-gonic/gin v1.10.0",
    "\tgithub.com/aws/aws-sdk-go-v2/service/s3 v1.60.0",
    "\tgithub.com/jackc/pgx/v5 v5.6.0",
    ")",
    "",
  ].join("\n"),
};

describe("lente de huellas (tarea 6A.3, ADR-040)", () => {
  it("servicios por variables, hosts, Terraform y dependencias, sin leer el .env real", async () => {
    const { graph } = await run({
      ...GO_API,
      "api/main.go": [
        "package main",
        "",
        'import "os"',
        "",
        "func main() {",
        '\t_ = os.Getenv("WHATSAPP_TOKEN")',
        '\t_ = os.Getenv("DATABASE_URL")',
        "}",
        "",
      ].join("\n"),
      "api/.env.example": [
        "DATABASE_URL=postgres://user:password@ep-a1.eu-central-1.aws.neon.tech/db",
        "AWS_REGION=eu-west-1",
        "",
      ].join("\n"),
      // Un .env con valores reales nunca se lee: Stripe no aparece.
      "api/.env": "STRIPE_SECRET_KEY=sk_live_no_se_lee\n",
      "infra/main.tf": [
        "terraform {",
        "  required_providers {",
        '    aws = { source = "hashicorp/aws" }',
        "  }",
        "}",
        'resource "aws_cognito_user_pool" "users" {}',
        "",
      ].join("\n"),
    });
    expect(services(graph)).toEqual([
      "cloud cloud:aws [AWS Cognito, AWS S3]",
      "external external:neondb []",
      "external external:whatsapp []",
    ]);
    expect(edges(graph)).toEqual([
      "app:api → cloud:aws",
      "app:api → external:neondb",
      "app:api → external:whatsapp",
      "system → cloud:aws",
    ]);
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/main.go:6 · WhatsApp: el código lee la variable WHATSAPP_TOKEN",
      "app:api footprints/dependency · AWS S3: dependencia github.com/aws/aws-sdk-go-v2/service/s3",
      "app:api footprints/env@api/.env.example:2 · AWS: variable de entorno AWS_REGION",
      "app:api footprints/host@api/.env.example:1 · NeonDB: host del proveedor en la configuración o el código",
      "system footprints/terraform-provider@infra/main.tf:3 · AWS: proveedor de Terraform",
      "system footprints/terraform@infra/main.tf:6 · AWS Cognito: recurso de Terraform aws_cognito_user_pool",
    ]);
    // Ni el valor ni el host llegan al grafo.
    const json = JSON.stringify(graph);
    expect(json).not.toContain("password");
    expect(json).not.toContain("ep-a1");
    expect(json).not.toContain("sk_live");
  });

  it("código JS y Python: process.env, import.meta.env y os.getenv; hosts solo en literales", async () => {
    const { graph } = await run({
      "web/package.json": '{"name":"web","dependencies":{"react":"19.0.0"}}',
      "web/src/main.ts": [
        "const a = import.meta.env.VITE_POSTHOG_KEY;",
        'const b = process.env["OPENAI_API_KEY"];',
        "// ep-x.supabase.co en un comentario no cuenta",
        'const db = "postgres://u@ep-x.eu.aws.neon.tech/x";',
        "",
      ].join("\n"),
      "worker/pyproject.toml": '[project]\nname = "worker"\ndependencies = ["requests"]\n',
      "worker/app.py": [
        "import os",
        'key = os.getenv("TWILIO_AUTH_TOKEN")',
        'other = os.environ["SENDGRID_API_KEY"]',
        "",
      ].join("\n"),
    });
    expect(services(graph)).toEqual([
      "external external:neondb []",
      "external external:openai []",
      "external external:sendgrid []",
      "external external:twilio []",
    ]);
    // PostHog es analítica: tecnología, no servicio con nodo (H7).
    expect(findings(graph)).toEqual([
      "app:web footprints/code-env@web/src/main.ts:2 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:web footprints/host@web/src/main.ts:4 · NeonDB: host del proveedor en la configuración o el código",
      "app:worker footprints/code-env@worker/app.py:2 · Twilio: el código lee la variable TWILIO_AUTH_TOKEN",
      "app:worker footprints/code-env@worker/app.py:3 · Sendgrid: el código lee la variable SENDGRID_API_KEY",
    ]);
  });

  it("código Java: System.getenv y hosts en literales y bloques de texto (ADR-046)", async () => {
    const { graph } = await run({
      "api/pom.xml":
        "<project><groupId>com.example</groupId><artifactId>api</artifactId><dependencies>" +
        "<dependency><groupId>com.auth0</groupId><artifactId>java-jwt</artifactId></dependency>" +
        "</dependencies></project>\n",
      "api/src/main/java/com/example/App.java": [
        "package com.example;",
        "class App {",
        '  String key = System.getenv("OPENAI_API_KEY");',
        '  String other = Other.getenv("TWILIO_AUTH_TOKEN");',
        "  // ep-x.supabase.co en un comentario no cuenta",
        '  String db = """',
        "    postgres://u@ep-x.eu.aws.neon.tech/x",
        '    """;',
        "}",
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/src/main/java/com/example/App.java:3 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/host@api/src/main/java/com/example/App.java:6 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });

  it("motores que se instalan en casa no son servicios; una nube de despliegue es el mismo nodo", async () => {
    const { graph } = await run({
      "web/package.json": JSON.stringify({
        name: "web",
        dependencies: { pg: "8.0.0", redis: "4.0.0", "@vercel/postgres": "0.10.0" },
      }),
      "compose.yaml": [
        "services:",
        "  web:",
        "    build: ./web",
        "    environment:",
        "      - POSTGRES_PASSWORD=x",
        "      - VERCEL_PROJECT_ID=x",
        "",
      ].join("\n"),
    });
    expect(services(graph)).toEqual(["cloud cloud:vercel [Vercel Postgres]"]);
  });

  it("acota los nodos de servicio y marca el grafo como parcial", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const rules = (await import("@specfy/stack-analyser")).rules.list;
    const names = rules
      .filter((r) => r.type === "payment" || r.type === "ai" || r.type === "communication")
      .flatMap((r) => r.dotenv ?? [])
      .filter((p) => p.endsWith("_") && p.length >= 4)
      .map((p) => `${p}KEY`);
    expect(catalog.fromEnvNames(names).length).toBeGreaterThan(MAX_SERVICE_NODES);
    const { graph, truncated, warnings } = await run({ ".env.example": names.join("=\n") });
    expect(services(graph)).toHaveLength(MAX_SERVICE_NODES);
    expect(truncated).toBe(true);
    expect(warnings.map((w) => w.message)).toContain(
      `máximo ${MAX_SERVICE_NODES} servicios externos`,
    );
  });

  it("subservicios cuelgan de su nube y las tablas usan claves del catálogo", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const info = (key: string) => {
      const found = catalog.byKey(key);
      if (found === undefined) throw new Error(`${key} no está en el catálogo`);
      return found;
    };
    expect(serviceOf(info("aws.s3"), catalog)).toEqual({
      id: "cloud:aws",
      kind: "cloud",
      name: "AWS",
      sub: "AWS S3",
    });
    expect(serviceOf(info("gcp.vertex"), catalog)?.id).toBe("cloud:google-cloud");
    expect(serviceOf(info("stripe"), catalog)?.id).toBe("external:stripe");
    expect(serviceOf(info("postgresql"), catalog)).toBeUndefined();
    expect(serviceOf(info("react"), catalog)).toBeUndefined();
    for (const key of [...LOCAL_ENGINES, ...Object.values(HOST_SUFFIXES)]) {
      expect(catalog.byKey(key)?.key).toBe(key);
    }
    const slugs = new Set(DEPLOY_TARGETS.map((t) => t.slug));
    for (const [key, slug] of Object.entries(CLOUD_SLUGS)) {
      expect(catalog.byKey(key)?.key).toBe(key);
      expect(slugs.has(slug)).toBe(true);
    }
  });

  it("código C#: Environment.GetEnvironmentVariable y hosts en literales (ADR-046)", async () => {
    const { graph } = await run({
      "api/Api.csproj":
        '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net8.0</TargetFramework>' +
        '</PropertyGroup><ItemGroup><PackageReference Include="RestSharp" Version="112.0.0" />' +
        "</ItemGroup></Project>\n",
      "api/Program.cs": [
        'var key = Environment.GetEnvironmentVariable("OPENAI_API_KEY");',
        'var other = Other.GetEnvironmentVariable("TWILIO_AUTH_TOKEN");',
        "// ep-x.supabase.co en un comentario no cuenta",
        'var db = $"postgres://u@ep-x.eu.aws.neon.tech/{name}";',
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/Program.cs:1 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/host@api/Program.cs:4 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });

  it("código PHP: getenv, env, $_ENV y $_SERVER; hosts en literales (ADR-046)", async () => {
    const { graph } = await run({
      "api/composer.json":
        '{"name":"acme/api","require":{"guzzlehttp/guzzle":"^7.9","firebase/php-jwt":"^6.10"}}\n',
      "api/src/config.php": [
        "<?php",
        "$a = getenv('OPENAI_API_KEY');",
        "$b = $_ENV['TWILIO_AUTH_TOKEN'];",
        '$c = env("SENDGRID_API_KEY");',
        "$d = other('RESEND_API_KEY');",
        "// ep-x.supabase.co en un comentario no cuenta",
        '$db = "postgres://u@ep-x.eu.aws.neon.tech/$name";',
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/src/config.php:2 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/code-env@api/src/config.php:3 · Twilio: el código lee la variable TWILIO_AUTH_TOKEN",
      "app:api footprints/code-env@api/src/config.php:4 · Sendgrid: el código lee la variable SENDGRID_API_KEY",
      "app:api footprints/host@api/src/config.php:7 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });

  it("código Ruby: ENV[] y ENV.fetch; hosts en literales (ADR-046)", async () => {
    const { graph } = await run({
      "api/Gemfile": 'source "https://rubygems.org"\ngem "rails"\ngem "jwt"\ngem "faraday"\n',
      "api/config/initializers/clients.rb": [
        'OPENAI = ENV["OPENAI_API_KEY"]',
        "TWILIO = ENV.fetch('TWILIO_AUTH_TOKEN')",
        'OTHER = Settings.fetch("SENDGRID_API_KEY")',
        "# ep-x.supabase.co en un comentario no cuenta",
        'DB = "postgres://u@ep-x.eu.aws.neon.tech/#{name}"',
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/config/initializers/clients.rb:1 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/code-env@api/config/initializers/clients.rb:2 · Twilio: el código lee la variable TWILIO_AUTH_TOKEN",
      "app:api footprints/host@api/config/initializers/clients.rb:5 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });

  it("código Rust: env::var, std::env::var y env!; hosts en literales (ADR-046)", async () => {
    const { graph } = await run({
      "api/Cargo.toml":
        '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\nreqwest = "0.12"\njsonwebtoken = "9"\n',
      "api/src/config.rs": [
        "use std::env;",
        'let a = env::var("OPENAI_API_KEY");',
        'let b = std::env::var("TWILIO_AUTH_TOKEN");',
        'let c = env!("SENDGRID_API_KEY");',
        'let d = other::var("RESEND_API_KEY");',
        "// ep-x.supabase.co en un comentario no cuenta",
        'let db = r#"postgres://u@ep-x.eu.aws.neon.tech/x"#;',
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/src/config.rs:2 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/code-env@api/src/config.rs:3 · Twilio: el código lee la variable TWILIO_AUTH_TOKEN",
      "app:api footprints/code-env@api/src/config.rs:4 · Sendgrid: el código lee la variable SENDGRID_API_KEY",
      "app:api footprints/host@api/src/config.rs:7 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });

  it("código Kotlin: System.getenv y hosts en literales (ADR-046)", async () => {
    const { graph } = await run({
      "api/build.gradle.kts":
        'plugins { kotlin("jvm") }\ndependencies {\n  implementation("io.ktor:ktor-client-core:3.0.0")\n  implementation("com.auth0:java-jwt:4.4.0")\n}\n',
      "api/settings.gradle.kts": 'rootProject.name = "api"\n',
      "api/src/main/kotlin/App.kt": [
        'val key = System.getenv("OPENAI_API_KEY")',
        'val other = Other.getenv("TWILIO_AUTH_TOKEN")',
        "// ep-x.supabase.co en un comentario no cuenta",
        'val db = "postgres://u@ep-x.eu.aws.neon.tech/$name"',
        "",
      ].join("\n"),
    });
    expect(findings(graph)).toEqual([
      "app:api footprints/code-env@api/src/main/kotlin/App.kt:1 · Openai: el código lee la variable OPENAI_API_KEY",
      "app:api footprints/host@api/src/main/kotlin/App.kt:4 · NeonDB: host del proveedor en la configuración o el código",
    ]);
  });
});
