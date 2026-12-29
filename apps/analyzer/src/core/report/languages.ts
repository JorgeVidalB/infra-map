/**
 * Lenguajes que reconoce la cobertura (ADR-038, K2 y K3), como datos. Tabla propia de extensiones
 * tomando como referencia `languages.yml` de GitHub Linguist (MIT); no se copia código.
 *
 * El estado de cada lenguaje es fijo:
 * - `analyzed`: tiene gramática y reglas (registro de `code/languages.ts`; los seis lenguajes de
 *   la 6A.6, ADR-046).
 * - `manifest-only`: solo se cuentan o leen sus archivos (Terraform, lente de despliegue), o se
 *   lee su manifiesto de dependencias pero no su código (6A.3b, ADR-044;
 *   Kotlin, 6A.3c, ADR-045).
 * - `unsupported`: no se lee.
 *
 * `gaps: false` marca lenguajes auxiliares (scripts de shell): salen en la lista de lenguajes,
 * pero no generan huecos, para no llenar el visor de avisos que no cambian el mapa.
 */
import path from "node:path";
import type { CoverageStatus } from "@infra-map/graph-schema";
import { SCRIPT_LANGUAGE } from "@infra-map/graph-schema/problems";
import { isSqlMigrationPath } from "../lens/data/sql.ts";

export interface LanguageInfo {
  name: string;
  status: CoverageStatus;
  /** `false` si no genera huecos (lenguaje auxiliar). Por defecto, `true`. */
  gaps?: boolean;
}

const JAVASCRIPT: LanguageInfo = { name: "JavaScript", status: "analyzed" };
const TYPESCRIPT: LanguageInfo = { name: "TypeScript", status: "analyzed" };
const PYTHON: LanguageInfo = { name: "Python", status: "analyzed" };
const unsupported = (name: string): LanguageInfo => ({
  name,
  status: "unsupported",
});
const SHELL: LanguageInfo = {
  name: SCRIPT_LANGUAGE,
  status: "unsupported",
  gaps: false,
};
const SQL_MIGRATIONS: LanguageInfo = {
  name: "SQL (migraciones)",
  status: "manifest-only",
};
/** Lenguajes cuyo manifiesto se lee (6A.3b, ADR-044); su código, todavía no (6A.6). */
const PHP: LanguageInfo = { name: "PHP", status: "analyzed" };
const RUBY: LanguageInfo = { name: "Ruby", status: "analyzed" };
const RUST: LanguageInfo = { name: "Rust", status: "analyzed" };
const JAVA: LanguageInfo = { name: "Java", status: "analyzed" };
const KOTLIN: LanguageInfo = { name: "Kotlin", status: "analyzed" };
/** Scripts de Gradle: los lee el detector de manifiestos, no las lentes (ADR-045, ADR-046). */
const KOTLIN_SCRIPT: LanguageInfo = { name: "Kotlin (Gradle)", status: "manifest-only" };
const CSHARP: LanguageInfo = { name: "C#", status: "analyzed" };
const POWERSHELL: LanguageInfo = {
  name: "PowerShell",
  status: "unsupported",
  gaps: false,
};

/** Extensión (en minúsculas) → lenguaje. Solo lenguajes de programación, no marcado ni datos. */
const BY_EXTENSION: ReadonlyMap<string, LanguageInfo> = new Map([
  [".js", JAVASCRIPT],
  [".jsx", JAVASCRIPT],
  [".mjs", JAVASCRIPT],
  [".cjs", JAVASCRIPT],
  [".ts", TYPESCRIPT],
  [".mts", TYPESCRIPT],
  [".cts", TYPESCRIPT],
  [".tsx", TYPESCRIPT],
  [".py", PYTHON],
  [".go", { name: "Go", status: "analyzed" }],
  [".tf", { name: "Terraform", status: "manifest-only" }],
  [".java", JAVA],
  [".kt", KOTLIN],
  [".kts", KOTLIN_SCRIPT],
  [".scala", unsupported("Scala")],
  [".groovy", unsupported("Groovy")],
  [".cs", CSHARP],
  [".fs", unsupported("F#")],
  [".vb", unsupported("Visual Basic")],
  [".php", PHP],
  [".rb", RUBY],
  [".rs", RUST],
  [".swift", unsupported("Swift")],
  [".c", unsupported("C")],
  [".h", unsupported("C")],
  [".cc", unsupported("C++")],
  [".cpp", unsupported("C++")],
  [".cxx", unsupported("C++")],
  [".hpp", unsupported("C++")],
  [".dart", unsupported("Dart")],
  [".ex", unsupported("Elixir")],
  [".exs", unsupported("Elixir")],
  [".erl", unsupported("Erlang")],
  [".clj", unsupported("Clojure")],
  [".hs", unsupported("Haskell")],
  [".ml", unsupported("OCaml")],
  [".elm", unsupported("Elm")],
  [".lua", unsupported("Lua")],
  [".pl", unsupported("Perl")],
  [".r", unsupported("R")],
  [".jl", unsupported("Julia")],
  [".zig", unsupported("Zig")],
  [".sol", unsupported("Solidity")],
  [".vue", unsupported("Vue")],
  [".svelte", unsupported("Svelte")],
  [".astro", unsupported("Astro")],
  [".sql", unsupported("SQL")],
  [".sh", SHELL],
  [".bash", SHELL],
  [".zsh", SHELL],
  [".ps1", POWERSHELL],
]);

/** Lenguaje de un archivo por su extensión, o `undefined` si no es código. */
export function languageOf(relPath: string): LanguageInfo | undefined {
  // Las migraciones `.sql` las lee la lente de datos (6A.4, ADR-042); el resto de SQL, no.
  if (isSqlMigrationPath(relPath)) return SQL_MIGRATIONS;
  return BY_EXTENSION.get(path.posix.extname(relPath).toLowerCase());
}

/**
 * Manifiestos conocidos que todavía no se leen (K5): nombre exacto o extensión → lenguaje. Al dar
 * soporte a uno, se quita de aquí (`go.mod` y `go.work` salieron con la 6A.2, ADR-039;
 * `composer.json`, `Gemfile` y `Cargo.toml`, con la 6A.3b, ADR-044; `pom.xml`, `build.gradle`,
 * `build.gradle.kts` y `.csproj`, con la 6A.3c, ADR-045).
 */
const UNREAD_MANIFESTS: ReadonlyMap<string, string> = new Map([
  ["Package.swift", "Swift"],
  ["mix.exs", "Elixir"],
  ["pubspec.yaml", "Dart"],
]);

const UNREAD_MANIFEST_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  [".fsproj", "F#"],
  [".vbproj", "Visual Basic"],
]);

/** Lenguaje de un manifiesto conocido que no se lee, o `undefined`. */
export function unreadManifest(name: string): string | undefined {
  return (
    UNREAD_MANIFESTS.get(name) ??
    UNREAD_MANIFEST_EXTENSIONS.get(path.posix.extname(name).toLowerCase())
  );
}
