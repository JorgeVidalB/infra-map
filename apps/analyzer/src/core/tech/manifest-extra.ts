/**
 * Reglas de PHP, Ruby y Rust que faltan en el catálogo de `stack-analyser` (tarea 6A.3b,
 * ADR-044, M3).
 *
 * El catálogo trae unas 250 reglas por ecosistema (SDKs, bases de datos, Sentry, Stripe…) y
 * Laravel, pero no Rails, Sinatra ni los frameworks web de Rust: sin ellas una API Rails o Axum
 * saldría como `module`. Como en `go-extra.ts`, la tabla es corta a propósito y un test comprueba
 * que no duplica el catálogo. Un ecosistema nuevo de manifiesto añade aquí su entrada.
 */
import type { TechInfo } from "./catalog.ts";

/** Ecosistemas con tabla propia en este archivo. */
export type ManifestExtraEcosystem = "php" | "ruby" | "rust";

/** Tecnologías que el catálogo no tiene. Las claves no deben existir en él. */
export const MANIFEST_EXTRA_TECHS: Readonly<Record<string, Omit<TechInfo, "key">>> = {
  // PHP
  cakephp: { name: "CakePHP", type: "framework" },
  codeigniter: { name: "CodeIgniter", type: "framework" },
  slim: { name: "Slim", type: "framework" },
  // Ruby
  grape: { name: "Grape", type: "framework" },
  hanami: { name: "Hanami", type: "framework" },
  sidekiq: { name: "Sidekiq", type: "queue" },
  sinatra: { name: "Sinatra", type: "framework" },
  // Rust
  actix: { name: "Actix Web", type: "framework" },
  axum: { name: "Axum", type: "framework" },
  rocket: { name: "Rocket", type: "framework" },
  warp: { name: "warp", type: "framework" },
};

/**
 * Dependencia → clave de tecnología (del catálogo, de `MANIFEST_EXTRA_TECHS` o de otra tabla
 * propia, como `grpc` de `go-extra.ts`). Nombres tal como se publican en cada registro.
 */
export const MANIFEST_EXTRA_DEPENDENCIES: Readonly<
  Record<ManifestExtraEcosystem, Readonly<Record<string, string>>>
> = {
  php: {
    "cakephp/cakephp": "cakephp",
    "codeigniter4/framework": "codeigniter",
    "slim/slim": "slim",
    "symfony/framework-bundle": "symfony",
  },
  ruby: {
    grape: "grape",
    hanami: "hanami",
    rails: "rails",
    railties: "rails",
    sidekiq: "sidekiq",
    sinatra: "sinatra",
  },
  rust: {
    "actix-web": "actix",
    axum: "axum",
    rocket: "rocket",
    tonic: "grpc",
    "tokio-postgres": "postgresql",
    warp: "warp",
  },
};
