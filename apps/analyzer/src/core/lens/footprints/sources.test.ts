import { describe, expect, it } from "vitest";
import {
  composeEnvNames,
  footprintFile,
  hostKeys,
  isEnvTemplate,
  templateEnvNames,
  terraformFacts,
} from "./sources.ts";

function file(filePath: string) {
  const at = filePath.lastIndexOf("/");
  return {
    path: filePath,
    name: filePath.slice(at + 1),
    dir: at === -1 ? "" : filePath.slice(0, at),
  };
}

describe("fuentes de la lente de huellas (tarea 6A.3, ADR-040)", () => {
  it("lee plantillas .env, compose, Terraform y YAML, pero nunca un .env con valores", () => {
    expect(footprintFile(file("api/.env.example"))).toBe("env-template");
    expect(footprintFile(file("api/example.env"))).toBe("env-template");
    expect(footprintFile(file("compose.yaml"))).toBe("compose");
    expect(footprintFile(file("infra/main.tf"))).toBe("terraform");
    expect(footprintFile(file("deploy/app.yml"))).toBe("yaml");
    expect(footprintFile(file("api/.env"))).toBeUndefined();
    expect(footprintFile(file("api/.env.local"))).toBeUndefined();
    expect(footprintFile(file("api/.env.production"))).toBeUndefined();
    expect(footprintFile(file("tests/.env.example"))).toBeUndefined();
    expect(footprintFile(file(".github/workflows/ci.yml"))).toBeUndefined();
    expect(isEnvTemplate(".env.SAMPLE")).toBe(true);
  });

  it("plantilla .env: solo nombres con formato, con su primera línea", () => {
    const names = templateEnvNames(
      [
        "# comentario",
        "AWS_REGION=eu-west-1",
        "export STRIPE_SECRET_KEY=",
        "lower_case=1",
        "AWS_REGION=otra",
        "X=1",
      ].join("\n"),
    );
    expect([...names]).toEqual([
      ["AWS_REGION", 2],
      ["STRIPE_SECRET_KEY", 3],
    ]);
  });

  it("compose: claves de environment en sus dos formas", () => {
    const names = composeEnvNames(
      [
        "services:",
        "  api:",
        "    environment:",
        "      - SENTRY_DSN=${SENTRY_DSN}",
        '      "WHATSAPP_TOKEN": x',
        "      REDIS_URL: redis://cache",
      ].join("\n"),
    );
    expect([...names.keys()]).toEqual(["SENTRY_DSN", "WHATSAPP_TOKEN", "REDIS_URL"]);
  });

  it("Terraform: recursos y proveedores, también en una sola línea y sin source", () => {
    const facts = terraformFacts(
      [
        "terraform {",
        "  required_providers {",
        '    aws = { source = "hashicorp/aws" }',
        '    neon = { source = "registry.terraform.io/kislerdm/neon" }',
        "  }",
        "}",
        'provider "google" {}',
        'resource "aws_s3_bucket" "photos" {}',
        'resource "AWS_BAD" "x" {}',
        'data "aws_iam_policy" "p" {}',
      ].join("\n"),
    );
    expect([...facts.resources]).toEqual([["aws_s3_bucket", 8]]);
    expect([...facts.providers]).toEqual([
      ["registry.terraform.io/hashicorp/aws", 3],
      ["registry.terraform.io/kislerdm/neon", 4],
      ["registry.terraform.io/hashicorp/google", 7],
    ]);
  });

  it("hosts: solo la clave del proveedor, con límites de etiqueta a cada lado", () => {
    const text = [
      "DATABASE_URL=postgres://user:pass@ep-a1.eu-central-1.aws.neon.tech/db",
      "OTHER=https://x.supabase.co.attacker.example/",
      "NOPE=.upstash.io",
    ].join("\n");
    expect([...hostKeys(text)]).toEqual([["neondb", 1]]);
    expect([...hostKeys("db.example.com")]).toEqual([]);
  });
});
