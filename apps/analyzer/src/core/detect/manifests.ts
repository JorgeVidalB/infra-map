/**
 * Detectores de PHP, Ruby y Rust (tarea 6A.3b, ADR-044) y de Java/Kotlin y .NET (tarea 6A.3c,
 * ADR-045): una `ManifestSpec` por lenguaje sobre el detector genérico. Un lenguaje nuevo con manifiesto de dependencias se añade aquí, con su lector
 * en `manifest/`, su ecosistema en `DependencyEcosystem` y su detector en `DEFAULT_DETECTORS`.
 */
import { parseCargoToml } from "../manifest/cargo.ts";
import { parseComposerJson } from "../manifest/composer.ts";
import { parseCsproj } from "../manifest/csproj.ts";
import { parseGemfile } from "../manifest/gemfile.ts";
import { parseGradle } from "../manifest/gradle.ts";
import { parsePomXml } from "../manifest/maven.ts";
import { createManifestDetector, type ManifestSpec } from "./manifest-detector.ts";
import type { Detector } from "./types.ts";

export const PHP_SPEC: ManifestSpec = {
  id: "php",
  files: [{ match: "composer.json", parse: parseComposerJson }],
  ecosystem: "php",
  languageKey: "php",
};

export const RUBY_SPEC: ManifestSpec = {
  id: "ruby",
  files: [{ match: "Gemfile", parse: parseGemfile }],
  ecosystem: "ruby",
  languageKey: "ruby",
};

export const RUST_SPEC: ManifestSpec = {
  id: "rust",
  files: [{ match: "Cargo.toml", parse: parseCargoToml }],
  ecosystem: "rust",
  languageKey: "rust",
};

/** Java y Kotlin: Maven antes que Gradle si conviven en la carpeta (C2). */
export const JVM_SPEC: ManifestSpec = {
  id: "jvm",
  files: [
    { match: "pom.xml", parse: parsePomXml },
    { match: "build.gradle.kts", parse: parseGradle },
    { match: "build.gradle", parse: parseGradle },
  ],
  ecosystem: "maven",
  languageKey: "java",
};

/** .NET: proyectos C# de estilo SDK. La versión es la de .NET (`TargetFramework`). */
export const DOTNET_SPEC: ManifestSpec = {
  id: "dotnet",
  files: [{ match: ".csproj", parse: parseCsproj }],
  ecosystem: "nuget",
  languageKey: "dotnet",
};

/** Todas las especificaciones, en el orden de sus detectores. */
export const MANIFEST_SPECS: readonly ManifestSpec[] = [
  PHP_SPEC,
  RUBY_SPEC,
  RUST_SPEC,
  JVM_SPEC,
  DOTNET_SPEC,
];

export const phpDetector: Detector = createManifestDetector(PHP_SPEC);
export const rubyDetector: Detector = createManifestDetector(RUBY_SPEC);
export const rustDetector: Detector = createManifestDetector(RUST_SPEC);
export const jvmDetector: Detector = createManifestDetector(JVM_SPEC);
export const dotnetDetector: Detector = createManifestDetector(DOTNET_SPEC);
