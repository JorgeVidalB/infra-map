/**
 * Qué archivos mira la lente de huellas y qué se saca de cada uno (tarea 6A.3, ADR-040, H2–H5).
 * Funciones puras sobre el texto ya leído. Solo salen nombres con formato estricto y claves del
 * catálogo: nunca un valor.
 */
import path from "node:path";
import { TEST_DIRS } from "../../code/files.ts";
import { isComposeFile } from "../../detect/docker-compose.ts";
import type { RepoFile } from "../../repo/reader.ts";
import { isTerraformResource } from "../../tech/catalog.ts";
import { HOST_SUFFIXES, MAX_ENV_NAMES_PER_FILE } from "./rules.ts";

export type FootprintFile = "env-template" | "compose" | "terraform" | "yaml";

/** Carpetas de pruebas y ejemplos: no describen lo que usa el proyecto. */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
  ...TEST_DIRS,
  "__fixtures__",
  "__mocks__",
  "example",
  "examples",
  "fixtures",
  "testdata",
]);

/** Sufijos de un `.env` que es una plantilla. Un `.env` con valores reales nunca se lee (H2). */
const ENV_TEMPLATE_SUFFIXES: ReadonlySet<string> = new Set([
  "defaults",
  "dist",
  "example",
  "sample",
  "template",
]);

/** Qué es el archivo para la lente (sin contar el código), o `undefined` si no lo lee. */
export function footprintFile(file: RepoFile): FootprintFile | undefined {
  const dirs = file.dir === "" ? [] : file.dir.split("/");
  if (dirs.some((dir) => dir.startsWith(".") || SKIPPED_DIRS.has(dir))) return undefined;
  const name = file.name;
  if (isEnvTemplate(name)) return "env-template";
  if (isComposeFile(name)) return "compose";
  const extension = path.posix.extname(name).toLowerCase();
  if (extension === ".tf") return "terraform";
  if (extension === ".yml" || extension === ".yaml") return "yaml";
  return undefined;
}

/** `.env.example`, `.env.sample`… (y `example.env`, otra forma habitual). */
export function isEnvTemplate(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith(".env.")) return ENV_TEMPLATE_SUFFIXES.has(lower.slice(".env.".length));
  return ENV_TEMPLATE_SUFFIXES.has(lower.replace(/\.env$/, ""));
}

/** `KEY=valor` o `export KEY=valor` de un `.env`. Solo se captura el nombre. */
const ENV_LINE = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{1,63})\s*=/;

/**
 * Nombres de variable de una plantilla `.env`, con la línea de su primera aparición. El valor no
 * se mira (los hosts, aparte).
 */
export function templateEnvNames(text: string): Map<string, number> {
  return namesByLine(text, ENV_LINE);
}

/**
 * Claves de `environment:` en docker-compose, en sus dos formas (`- KEY=valor` y `KEY: valor`).
 * Sin parsear el YAML: en un compose, una clave en mayúsculas es siempre una variable.
 */
const COMPOSE_ENV_LINE = /^\s*(?:-\s*)?["']?([A-Z][A-Z0-9_]{1,63})["']?\s*[:=]/;

export function composeEnvNames(text: string): Map<string, number> {
  return namesByLine(text, COMPOSE_ENV_LINE);
}

function namesByLine(text: string, pattern: RegExp): Map<string, number> {
  const names = new Map<string, number>();
  for (const [index, line] of text.split("\n").entries()) {
    const name = pattern.exec(line)?.[1];
    if (name === undefined || names.has(name)) continue;
    names.set(name, index + 1);
    if (names.size >= MAX_ENV_NAMES_PER_FILE) break;
  }
  return names;
}

/** `resource "aws_s3_bucket" "nombre" {` (H5). */
const TERRAFORM_RESOURCE_LINE = /^\s*resource\s+"([a-z][a-z0-9_]{0,111})"/;

/**
 * `source = "hashicorp/aws"` o `source = "registry.terraform.io/hashicorp/aws"`, también dentro
 * de `aws = { source = "…" }`.
 */
const TERRAFORM_SOURCE_LINE =
  /\bsource\s*=\s*"(?:registry\.terraform\.io\/)?([a-z0-9][a-z0-9-]{0,63})\/([a-z0-9][a-z0-9-]{0,63})"/;

/** `provider "aws" {`: sin `source`, Terraform lo busca en `hashicorp/`. */
const TERRAFORM_PROVIDER_LINE = /^\s*provider\s+"([a-z0-9][a-z0-9-]{0,63})"/;

/** Tipos de recurso y proveedores de un `.tf`, cada uno con la línea de su primera aparición. */
export interface TerraformFacts {
  /** Tipos de recurso (`aws_s3_bucket`). */
  resources: Map<string, number>;
  /** Proveedores con su registro (`registry.terraform.io/hashicorp/aws`). */
  providers: Map<string, number>;
}

/** Guarda la primera línea de cada nombre. */
function addFirst(map: Map<string, number>, name: string, line: number): void {
  if (!map.has(name)) map.set(name, line);
}

export function terraformFacts(text: string): TerraformFacts {
  const resources = new Map<string, number>();
  const providers = new Map<string, number>();
  for (const [index, line] of text.split("\n").entries()) {
    const resource = TERRAFORM_RESOURCE_LINE.exec(line)?.[1];
    if (resource !== undefined && isTerraformResource(resource))
      addFirst(resources, resource, index + 1);
    const source = TERRAFORM_SOURCE_LINE.exec(line);
    if (source) addFirst(providers, `registry.terraform.io/${source[1]}/${source[2]}`, index + 1);
    const provider = TERRAFORM_PROVIDER_LINE.exec(line)?.[1];
    if (provider !== undefined) {
      addFirst(providers, `registry.terraform.io/hashicorp/${provider}`, index + 1);
    }
    if (resources.size + providers.size >= MAX_ENV_NAMES_PER_FILE) break;
  }
  return { resources, providers };
}

/** Carácter que puede formar parte de una etiqueta de host. */
const HOST_CHAR = /[a-z0-9-]/;

/**
 * Claves de los proveedores cuyo sufijo de host aparece en el texto (H4): `ep-x.neon.tech` →
 * `neondb`, con la línea de la primera aparición. Delante del sufijo tiene que haber una etiqueta y detrás, algo que no siga el host
 * (`.neon.tech.otro.com` no cuenta). Solo se devuelven claves de `HOST_SUFFIXES`.
 */
export function hostKeys(text: string): Map<string, number> {
  const keys = new Map<string, number>();
  for (const [suffix, key] of Object.entries(HOST_SUFFIXES)) {
    for (let at = text.indexOf(suffix); at !== -1; at = text.indexOf(suffix, at + 1)) {
      const before = text[at - 1];
      const after = text[at + suffix.length];
      if (before === undefined || !HOST_CHAR.test(before)) continue;
      if (after !== undefined && (after === "." || HOST_CHAR.test(after))) continue;
      if (!keys.has(key)) keys.set(key, lineAt(text, at));
      break;
    }
  }
  return keys;
}

/** Línea (desde 1) de la posición `index`. */
function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) line++;
  return line;
}
