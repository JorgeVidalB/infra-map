/**
 * Lectura de `Cargo.toml` (tarea 6A.3b, ADR-044, M2) con `parseToml` (tope y errores ya
 * acotados), sin ejecutar Cargo ni leer `Cargo.lock`.
 *
 * - Solo un manifiesto con `[package]` es una app; la raíz de un workspace sin él no lo es.
 * - `[dependencies]` y `[target.<cfg>.dependencies]` son de ejecución; `dev-dependencies` y
 *   `build-dependencies`, no. Un crate renombrado (`alias = { package = "real" }`) cuenta por su
 *   nombre real. Solo nombres que pasan `isCrateName`.
 * - La versión declarada de una dependencia se copia solo si es `X.Y.Z` (o `=X.Y.Z`), sin rangos; con
 *   `workspace = true` vive en otro archivo y no se busca.
 * - `package.rust-version`: la versión de Rust, con formato estricto.
 */
import { isCrateName, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import {
  EXACT_VERSION,
  LANGUAGE_VERSION,
  isRecord,
  own,
  type AppManifest,
} from "./app-manifest.ts";
import { parseToml } from "./toml.ts";

/** Tablas de `[target]` que se miran como mucho. */
const MAX_TARGETS = 50;

/** El manifiesto, o `undefined` si no es TOML válido. */
export function parseCargoToml(text: string): AppManifest | undefined {
  const toml = parseToml(text);
  if (toml === undefined) return undefined;
  const pkg = own(toml, "package");
  const dependencies = new Map<string, string | undefined>();
  addDependencies(dependencies, own(toml, "dependencies"));
  const target = own(toml, "target");
  if (isRecord(target)) {
    for (const cfg of Object.values(target).slice(0, MAX_TARGETS)) {
      if (isRecord(cfg)) addDependencies(dependencies, own(cfg, "dependencies"));
    }
  }
  if (!isRecord(pkg)) return { isApp: false, dependencies };
  const name = own(pkg, "name");
  const rustVersion = own(pkg, "rust-version");
  return {
    isApp: true,
    name: typeof name === "string" ? name : undefined,
    languageVersion:
      typeof rustVersion === "string" && LANGUAGE_VERSION.test(rustVersion)
        ? rustVersion
        : undefined,
    dependencies,
  };
}

function addDependencies(out: Map<string, string | undefined>, table: unknown): void {
  if (!isRecord(table)) return;
  for (const [key, spec] of Object.entries(table)) {
    if (out.size >= MAX_DEPENDENCY_NAMES) return;
    const renamed = isRecord(spec) ? own(spec, "package") : undefined;
    const name = typeof renamed === "string" ? renamed : key;
    if (!isCrateName(name) || out.has(name)) continue;
    const declared = typeof spec === "string" ? spec : isRecord(spec) ? own(spec, "version") : "";
    out.set(name, exactVersion(declared));
  }
}

function exactVersion(declared: unknown): string | undefined {
  if (typeof declared !== "string") return undefined;
  const version = declared.trim().replace(/^=\s?/, "");
  return EXACT_VERSION.test(version) ? version : undefined;
}
