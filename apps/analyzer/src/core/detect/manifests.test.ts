import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { ROOT_ID } from "../ids.ts";
import { dockerComposeDetector } from "./docker-compose.ts";
import { DEFAULT_DETECTORS } from "./index.ts";
import { displayName } from "./manifest-detector.ts";
import {
  dotnetDetector,
  jvmDetector,
  phpDetector,
  rubyDetector,
  rustDetector,
} from "./manifests.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-21T12:00:00Z");
const DETECTORS = [phpDetector, rubyDetector, rustDetector];
const run = async (files: Record<string, string>, detectors = DETECTORS) => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, {
    now,
    name: "demo",
    detectors,
    lenses: [],
  });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};

const COMPOSER = JSON.stringify({
  name: "acme/shop",
  require: {
    php: "^8.2",
    "laravel/framework": "^11.0",
    "stripe/stripe-php": "^15.0",
  },
  "require-dev": { "phpunit/phpunit": "^11.0" },
});

const GEMFILE =
  'ruby "3.3.0"\ngem "rails", "~> 7.1"\ngem "pg"\ngroup :test do\n  gem "rspec"\nend\n';

const CARGO = '[package]\nname = "gateway"\n\n[dependencies]\naxum = "0.7.5"\nredis = "0.27.0"\n';

describe("detectores de PHP, Ruby y Rust (tarea 6A.3b, ADR-044)", () => {
  it("están en DEFAULT_DETECTORS", () => {
    const ids = DEFAULT_DETECTORS.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(["php", "ruby", "rust"]));
  });

  it("un repo políglota: una app backend por manifiesto, con su stack", async () => {
    const { graph, warnings } = await run({
      "shop/composer.json": COMPOSER,
      "shop/index.php": "<?php\n",
      "web/Gemfile": GEMFILE,
      "gateway/Cargo.toml": CARGO,
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name, n.location?.path])).toEqual([
      [ROOT_ID, "system", "demo", undefined],
      ["app:gateway", "backend", "gateway", "gateway/"],
      ["app:shop", "backend", "shop", "shop/"],
      ["app:web", "backend", "web", "web/"],
    ]);
    const tech = Object.fromEntries(graph.nodes.map((n) => [n.id, n.tech]));
    // Axum lleva su versión; la de `redis` (el cliente) no es la del servicio.
    expect(tech["app:gateway"]).toEqual([
      { name: "Axum", version: "0.7.5" },
      { name: "Redis" },
      { name: "Rust" },
    ]);
    expect(tech["app:shop"]).toEqual([
      { name: "Laravel" },
      { name: "PHP", version: "8.2" },
      { name: "Stripe" },
    ]);
    expect(tech["app:web"]).toEqual([
      { name: "Postgres" },
      { name: "Rails" },
      { name: "Ruby", version: "3.3.0" },
    ]);
  });

  it("workspace de Cargo: cada crate es una app y la raíz no lo es", async () => {
    const { graph } = await run({
      "Cargo.toml": '[workspace]\nmembers = ["crates/a", "crates/b"]\n',
      "crates/a/Cargo.toml": '[package]\nname = "a"\n',
      "crates/b/Cargo.toml": '[package]\nname = "b"\n',
    });
    expect(graph.nodes.map((n) => [n.id, n.kind])).toEqual([
      [ROOT_ID, "system"],
      ["app:crates/a", "module"],
      ["app:crates/b", "module"],
    ]);
  });

  it("se fusiona con el build de docker-compose de la misma carpeta", async () => {
    const { graph } = await run(
      {
        "docker-compose.yml": "services:\n  web:\n    build: ./web\n",
        "web/Gemfile": GEMFILE,
      },
      [dockerComposeDetector, rubyDetector],
    );
    const web = graph.nodes.find((n) => n.id === "app:web");
    expect(web?.kind).toBe("backend");
    expect(web?.tech?.map((t) => t.name)).toContain("Rails");
  });

  it("ignora carpetas de pruebas y ocultas, y manifiestos rotos sin avisar", async () => {
    const { graph, warnings } = await run({
      "tests/app/Gemfile": GEMFILE,
      ".tools/Cargo.toml": CARGO,
      "broken/composer.json": "{",
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });

  it("un nombre con forma de secreto no llega al grafo: se usa la carpeta", async () => {
    const { graph } = await run({
      "svc/Cargo.toml": `[package]\nname = "${FAKE_SECRET}"\n`,
    });
    expect(graph.nodes[1]?.name).toBe("svc");
    expect(JSON.stringify(graph)).not.toContain(FAKE_SECRET);
  });

  it("las lentes reciben las dependencias: ORM y autenticación de Laravel y Rails", async () => {
    repo = await makeRepo({
      "shop/composer.json": '{"require":{"laravel/framework":"^11.0","laravel/sanctum":"^4.0"}}',
      "web/Gemfile": 'gem "rails"\ngem "devise"\n',
    });
    const { graph } = await analyze(repo.root, {
      now,
      name: "demo",
      detectors: DETECTORS,
    });
    expect(graph.findings.map((f) => [f.nodeId, f.message])).toEqual(
      expect.arrayContaining([
        ["app:shop", "Autenticación: Laravel Sanctum"],
        ["app:shop", "ORM: Eloquent"],
        ["app:web", "Autenticación: Devise"],
        ["app:web", "ORM: Active Record"],
      ]),
    );
  });

  it("displayName: último segmento seguro de vendor/paquete", () => {
    expect(displayName("acme/shop")).toBe("shop");
    expect(displayName("gateway")).toBe("gateway");
    expect(displayName("acme/<script>")).toBeUndefined();
    expect(displayName(undefined)).toBeUndefined();
  });
});

const POM = `<project>
  <artifactId>orders</artifactId>
  <properties><java.version>21</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-data-jpa</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-security</artifactId></dependency>
    <dependency><groupId>org.postgresql</groupId><artifactId>postgresql</artifactId></dependency>
  </dependencies>
</project>`;

const GRADLE_KTS = `plugins { id("io.ktor.plugin") version "2.3.12" }
dependencies { implementation("redis.clients:jedis:5.1.3") }
`;

const CSPROJ = `<Project Sdk="Microsoft.NET.Sdk.Web">
  <PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.EntityFrameworkCore" Version="8.0.6" />
    <PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="8.0.4" />
    <PackageReference Include="Microsoft.AspNetCore.Authentication.JwtBearer" Version="8.0.6" />
  </ItemGroup>
</Project>`;

describe("detectores de Java/Kotlin y .NET (tarea 6A.3c, ADR-045)", () => {
  const JVM_DOTNET = [jvmDetector, dotnetDetector];

  it("están en DEFAULT_DETECTORS", () => {
    const ids = DEFAULT_DETECTORS.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(["jvm", "dotnet"]));
  });

  it("Maven, Gradle y .csproj: una app backend por carpeta, con su stack", async () => {
    const { graph, warnings } = await run(
      {
        "orders/pom.xml": POM,
        "orders/src/main/java/App.java": "class App {}\n",
        "chat/build.gradle.kts": GRADLE_KTS,
        "billing/Billing.Api.csproj": CSPROJ,
        "billing/Program.cs": "\n",
      },
      JVM_DOTNET,
    );
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name])).toEqual([
      [ROOT_ID, "system", "demo"],
      ["app:billing", "backend", "billing"],
      ["app:chat", "backend", "chat"],
      ["app:orders", "backend", "orders"],
    ]);
    const tech = Object.fromEntries(graph.nodes.map((n) => [n.id, n.tech]));
    expect(tech["app:orders"]).toEqual([
      { name: "Hibernate" },
      { name: "Java", version: "21" },
      { name: "Postgres" },
      { name: "Spring Boot" },
    ]);
    expect(tech["app:chat"]).toEqual([{ name: "Java" }, { name: "Ktor" }, { name: "Redis" }]);
    expect(tech["app:billing"]).toEqual([
      { name: ".NET", version: "8.0" },
      { name: "ASP.NET Core" },
      { name: "Entity Framework Core" },
      { name: "Postgres" },
    ]);
  });

  it("pom.xml gana a build.gradle en la misma carpeta; entre .csproj, el primero", async () => {
    const { graph } = await run(
      {
        "svc/pom.xml": POM,
        "svc/build.gradle": "apply plugin: 'application'\n",
        "api/B.csproj": '<Project Sdk="Microsoft.NET.Sdk"/>',
        "api/A.CSPROJ": CSPROJ,
      },
      JVM_DOTNET,
    );
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID, "app:api", "app:svc"]);
    const svc = graph.nodes.find((n) => n.id === "app:svc");
    expect(svc?.tech?.find((t) => t.name === "Java")).toEqual({
      name: "Java",
      version: "21",
    });
  });

  it("agregadores, bibliotecas y proyectos de test no son apps", async () => {
    const { graph } = await run(
      {
        "pom.xml": "<project><packaging>pom</packaging></project>",
        "lib/Lib.csproj": '<Project Sdk="Microsoft.NET.Sdk"/>',
        "build.gradle": "allprojects { }\n",
      },
      JVM_DOTNET,
    );
    expect(graph.nodes.map((n) => n.id)).toEqual([ROOT_ID]);
  });

  it("las lentes reciben las dependencias: ORM y autenticación de Spring y ASP.NET Core", async () => {
    repo = await makeRepo({
      "orders/pom.xml": POM,
      "billing/Billing.csproj": CSPROJ,
    });
    const { graph } = await analyze(repo.root, {
      now,
      name: "demo",
      detectors: JVM_DOTNET,
    });
    expect(graph.findings.map((f) => [f.nodeId, f.message])).toEqual(
      expect.arrayContaining([
        ["app:billing", "Autenticación: JWT Bearer de ASP.NET Core"],
        ["app:billing", "ORM: Entity Framework Core"],
        ["app:orders", "Autenticación: Spring Security"],
        ["app:orders", "ORM: Spring Data JPA"],
      ]),
    );
  });
});
