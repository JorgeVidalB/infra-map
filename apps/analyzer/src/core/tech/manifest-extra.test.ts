import { describe, expect, it } from "vitest";
import {
  isComposerName,
  isCrateName,
  isGemName,
  isMavenCoordinate,
  isNugetId,
  sanitizeDependencyNames,
  tableKey,
} from "./catalog.ts";
import { BACKEND_KEYS } from "./kind.ts";
import { MANIFEST_EXTRA_DEPENDENCIES, MANIFEST_EXTRA_TECHS } from "./manifest-extra.ts";
import { loadStackAnalyserCatalog } from "./stack-analyser.ts";

const keysOf = async (ecosystem: "php" | "ruby" | "rust" | "maven" | "nuget", names: string[]) => {
  const catalog = await loadStackAnalyserCatalog();
  return catalog.fromDependencies(ecosystem, names).map((m) => [m.key, m.dependency]);
};

describe("catálogo de PHP, Ruby y Rust (tarea 6A.3b, ADR-044, M3)", () => {
  it("PHP: catálogo (Laravel, Stripe, Predis) y tabla propia (Symfony, Slim)", async () => {
    expect(
      await keysOf("php", [
        "laravel/framework",
        "stripe/stripe-php",
        "predis/predis",
        "symfony/framework-bundle",
        "slim/slim",
        "ext-json",
        "php",
      ]),
    ).toEqual([
      ["laravel", "laravel/framework"],
      ["redis", "predis/predis"],
      ["slim", "slim/slim"],
      ["stripe", "stripe/stripe-php"],
      ["symfony", "symfony/framework-bundle"],
    ]);
  });

  it("Ruby: catálogo (pg, Sentry) y tabla propia (Rails, Sidekiq)", async () => {
    expect(await keysOf("ruby", ["rails", "pg", "sentry-ruby", "sidekiq", "../x"])).toEqual([
      ["postgresql", "pg"],
      ["rails", "rails"],
      ["sentry", "sentry-ruby"],
      ["sidekiq", "sidekiq"],
    ]);
  });

  it("Rust: catálogo (Redis, AWS S3) y tabla propia (Axum, tokio-postgres, tonic)", async () => {
    expect(
      await keysOf("rust", ["axum", "redis", "aws-sdk-s3", "tokio-postgres", "tonic", "9bad"]),
    ).toEqual([
      ["aws", "aws-sdk-s3"],
      ["aws.s3", "aws-sdk-s3"],
      ["axum", "axum"],
      ["grpc", "tonic"],
      ["postgresql", "tokio-postgres"],
      ["redis", "redis"],
    ]);
  });

  it("la tabla propia no duplica el catálogo y todas sus claves existen", async () => {
    const { dependencies, tech } = await import("@specfy/stack-analyser");
    const catalog = await loadStackAnalyserCatalog();
    for (const [ecosystem, table] of Object.entries(MANIFEST_EXTRA_DEPENDENCIES)) {
      // Maven y NuGet no tienen reglas en el catálogo (ADR-045): no hay nada que duplicar.
      const inCatalog = ecosystem !== "maven" && ecosystem !== "nuget";
      for (const [name, key] of Object.entries(table)) {
        const fromCatalog = inCatalog
          ? [...dependencies.detect([name], ecosystem as "php").keys()]
          : [];
        expect(fromCatalog).not.toContain(key);
        expect(catalog.byKey(key)).toBeDefined();
      }
    }
    const known: Readonly<Record<string, unknown>> = tech.indexed;
    expect(Object.keys(MANIFEST_EXTRA_TECHS).filter((key) => Object.hasOwn(known, key))).toEqual(
      [],
    );
  });

  it("los frameworks web nuevos cuentan como backend", () => {
    for (const key of ["laravel", "symfony", "slim", "rails", "sinatra", "axum", "actix"]) {
      expect(BACKEND_KEYS.has(key)).toBe(true);
    }
  });
});

describe("nombres de paquete (ADR-044, M2)", () => {
  it("isComposerName: vendor/paquete en minúsculas, sin paquetes de plataforma", () => {
    expect(isComposerName("laravel/framework")).toBe(true);
    expect(isComposerName("symfony/http-kernel")).toBe(true);
    expect(isComposerName("a.b_c/d--e")).toBe(true);
    for (const bad of ["php", "ext-json", "Laravel/Framework", "a/b/c", "a//b", "-a/b", "a/b-"]) {
      expect(isComposerName(bad)).toBe(false);
    }
    expect(isComposerName(`${"a".repeat(150)}/${"b".repeat(60)}`)).toBe(false);
  });

  it("isComposerName responde rápido ante entradas hostiles (sin retroceso exponencial)", () => {
    const start = performance.now();
    isComposerName(`${"a-".repeat(90)}/${"b-".repeat(5)}!`);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it("isGemName e isCrateName", () => {
    expect(isGemName("aws-sdk-s3")).toBe(true);
    expect(isGemName("net_http.x")).toBe(true);
    expect(isGemName("../x")).toBe(false);
    expect(isGemName("-x")).toBe(false);
    expect(isCrateName("tokio")).toBe(true);
    expect(isCrateName("lambda_runtime")).toBe(true);
    expect(isCrateName("9lives")).toBe(false);
    expect(isCrateName("a".repeat(65))).toBe(false);
  });

  it("sanitizeDependencyNames valida por ecosistema y conserva el nombre tal cual", () => {
    expect(sanitizeDependencyNames("ruby", ["Rails", "pg", "pg", "x y"])).toEqual(["Rails", "pg"]);
    expect(sanitizeDependencyNames("rust", ["serde", "Serde_json", "../x"])).toEqual([
      "Serde_json",
      "serde",
    ]);
  });
});

describe("catálogo de Maven y NuGet (tarea 6A.3c, ADR-045, C7)", () => {
  it("Maven: solo la tabla propia, por coordenada exacta", async () => {
    expect(
      await keysOf("maven", [
        "org.springframework.boot:spring-boot-starter-web",
        "org.postgresql:postgresql",
        "io.quarkus:quarkus-core",
        "com.google.guava:guava",
        "no-coordinate",
      ]),
    ).toEqual([
      ["postgresql", "org.postgresql:postgresql"],
      ["quarkus", "io.quarkus:quarkus-core"],
      ["spring-boot", "org.springframework.boot:spring-boot-starter-web"],
    ]);
  });

  it("NuGet: sin distinguir mayúsculas y con el id tal cual", async () => {
    expect(
      await keysOf("nuget", ["Microsoft.AspNetCore.App", "StackExchange.Redis", "../x"]),
    ).toEqual([
      ["aspnetcore", "Microsoft.AspNetCore.App"],
      ["redis", "StackExchange.Redis"],
    ]);
    expect(tableKey("nuget", "Dapper")).toBe("dapper");
  });

  it("los frameworks web de Java, Kotlin y .NET cuentan como backend", () => {
    for (const key of ["spring-boot", "quarkus", "micronaut", "ktor", "javalin", "aspnetcore"]) {
      expect(BACKEND_KEYS.has(key)).toBe(true);
    }
  });

  it("isMavenCoordinate e isNugetId", () => {
    expect(isMavenCoordinate("org.springframework.boot:spring-boot")).toBe(true);
    expect(isMavenCoordinate("org.x:a:1.0.0")).toBe(false);
    expect(isMavenCoordinate(":a")).toBe(false);
    expect(isMavenCoordinate("../x:y")).toBe(false);
    expect(isNugetId("Npgsql.EntityFrameworkCore.PostgreSQL")).toBe(true);
    expect(isNugetId("bcrypt.net-next")).toBe(true);
    expect(isNugetId("a..b")).toBe(false);
    expect(isNugetId("../x")).toBe(false);
    expect(isNugetId("a".repeat(101))).toBe(false);
  });
});
