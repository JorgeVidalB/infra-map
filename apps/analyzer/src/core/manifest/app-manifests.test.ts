import { describe, expect, it } from "vitest";
import { parseCargoToml } from "./cargo.ts";
import { parseComposerJson } from "./composer.ts";
import { parseGemfile } from "./gemfile.ts";

const deps = (manifest: { dependencies: Map<string, string | undefined> } | undefined) => [
  ...(manifest?.dependencies ?? []),
];

describe("composer.json (tarea 6A.3b, ADR-044, M2)", () => {
  it("lee require (sin require-dev ni paquetes de plataforma) y la versión de PHP", () => {
    const manifest = parseComposerJson(
      JSON.stringify({
        name: "acme/shop",
        require: {
          php: "^8.2",
          "ext-json": "*",
          "laravel/framework": "^11.0",
          "Bad/Name": "1.0",
        },
        "require-dev": { "phpunit/phpunit": "^11" },
      }),
    );
    expect(manifest).toEqual({
      isApp: true,
      name: "acme/shop",
      languageVersion: "8.2",
      dependencies: new Map([["laravel/framework", undefined]]),
    });
  });

  it("una restricción compuesta de PHP no da versión", () => {
    expect(parseComposerJson('{"require":{"php":"^8.2 || ^8.3"}}')?.languageVersion).toBe(
      undefined,
    );
    expect(parseComposerJson('{"require":{"php":">=8.1"}}')?.languageVersion).toBe("8.1");
  });

  it("JSON roto o que no es un objeto: undefined; __proto__ no contamina", () => {
    expect(parseComposerJson("{")).toBeUndefined();
    expect(parseComposerJson("[]")).toBeUndefined();
    const manifest = parseComposerJson('{"__proto__":{"require":{"a/b":"1"}}}');
    expect(deps(manifest)).toEqual([]);
    expect(({} as Record<string, unknown>).require).toBeUndefined();
  });
});

describe("Gemfile (tarea 6A.3b, ADR-044, M2)", () => {
  const GEMFILE = [
    'source "https://rubygems.org"',
    'ruby "3.3.0"',
    "",
    'gem "rails", "~> 7.1"',
    "gem 'pg' # base de datos",
    'gem("puma", ">= 5")',
    'gem "rspec-rails", group: :test',
    'gem "rubocop", groups: [:development, :test], require: false',
    'gem "sidekiq", :group => [:default, :test]',
    "",
    "group :development, :test do",
    '  gem "debug"',
    "  platforms :mri do",
    '    gem "byebug"',
    "  end",
    "end",
    "",
    "if ENV['REDIS']",
    '  gem "redis"',
    "end",
    'gem "../fuera"',
    "gemspec",
  ].join("\n");

  it("lee gemas de ejecución y la versión de Ruby; los grupos de desarrollo no cuentan", () => {
    const manifest = parseGemfile(GEMFILE);
    expect(manifest.languageVersion).toBe("3.3.0");
    expect([...manifest.dependencies.keys()]).toEqual(["rails", "pg", "puma", "sidekiq", "redis"]);
  });

  it("un # dentro de una cadena no es un comentario", () => {
    expect([
      ...parseGemfile('gem "a", git: "https://x.test/#frag"\ngem "b"').dependencies.keys(),
    ]).toEqual(["a", "b"]);
  });

  it("un end de más no rompe la lectura y las líneas enormes se saltan", () => {
    const manifest = parseGemfile(`end\nend\ngem "a"\ngem "${"b".repeat(2000)}"`);
    expect([...manifest.dependencies.keys()]).toEqual(["a"]);
  });
});

describe("Cargo.toml (tarea 6A.3b, ADR-044, M2)", () => {
  const CARGO = [
    "[package]",
    'name = "api"',
    'rust-version = "1.80"',
    "",
    "[dependencies]",
    'axum = "0.7.5"',
    'tokio = { version = "1", features = ["full"] }',
    'pg = { package = "tokio-postgres", version = "=0.7.12" }',
    "serde = { workspace = true }",
    "",
    "[target.'cfg(unix)'.dependencies]",
    'nix = "0.29.0"',
    "",
    "[dev-dependencies]",
    'mockall = "0.13.0"',
    "",
    "[build-dependencies]",
    'cc = "1.1.0"',
  ].join("\n");

  it("lee dependencias de ejecución con su versión exacta y el nombre real de un alias", () => {
    expect(parseCargoToml(CARGO)).toEqual({
      isApp: true,
      name: "api",
      languageVersion: "1.80",
      dependencies: new Map([
        ["axum", "0.7.5"],
        ["tokio", undefined],
        ["tokio-postgres", "0.7.12"],
        ["serde", undefined],
        ["nix", "0.29.0"],
      ]),
    });
  });

  it("la raíz de un workspace sin [package] no es una app; TOML roto: undefined", () => {
    expect(parseCargoToml('[workspace]\nmembers = ["api"]\n')?.isApp).toBe(false);
    expect(parseCargoToml("[package\n")).toBeUndefined();
  });
});
