/**
 * Detectores de PHP, Ruby y Rust (tarea 6A.3b, ADR-044): una `ManifestSpec` por lenguaje sobre el
 * detector genérico. Un lenguaje nuevo con manifiesto de dependencias se añade aquí, con su lector
 * en `manifest/`, su ecosistema en `DependencyEcosystem` y su detector en `DEFAULT_DETECTORS`.
 */
import { parseCargoToml } from "../manifest/cargo.ts";
import { parseComposerJson } from "../manifest/composer.ts";
import { parseGemfile } from "../manifest/gemfile.ts";
import { createManifestDetector, type ManifestSpec } from "./manifest-detector.ts";
import type { Detector } from "./types.ts";

export const PHP_SPEC: ManifestSpec = {
  id: "php",
  fileName: "composer.json",
  ecosystem: "php",
  languageKey: "php",
  parse: parseComposerJson,
};

export const RUBY_SPEC: ManifestSpec = {
  id: "ruby",
  fileName: "Gemfile",
  ecosystem: "ruby",
  languageKey: "ruby",
  parse: parseGemfile,
};

export const RUST_SPEC: ManifestSpec = {
  id: "rust",
  fileName: "Cargo.toml",
  ecosystem: "rust",
  languageKey: "rust",
  parse: parseCargoToml,
};

export const phpDetector: Detector = createManifestDetector(PHP_SPEC);
export const rubyDetector: Detector = createManifestDetector(RUBY_SPEC);
export const rustDetector: Detector = createManifestDetector(RUST_SPEC);
