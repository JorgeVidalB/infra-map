/**
 * Detectores que usa `analyze` por defecto. Se agregan a partir de la tarea 3.2; el override del
 * usuario (`infra-map-yaml`, 3.6) también es uno más. Go, desde la 6A.2 (ADR-039); PHP, Ruby y
 * Rust, desde la 6A.3b (ADR-044); Java/Kotlin y .NET, desde la 6A.3c (ADR-045).
 */
import { dockerComposeDetector } from "./docker-compose.ts";
import { goDetector } from "./go.ts";
import { infraMapYamlDetector } from "./infra-map-yaml.ts";
import {
  dotnetDetector,
  jvmDetector,
  phpDetector,
  rubyDetector,
  rustDetector,
} from "./manifests.ts";
import { packageJsonDetector } from "./package-json.ts";
import { pythonDetector } from "./python.ts";
import type { Detector } from "./types.ts";

export {
  createDockerComposeDetector,
  DOCKER_COMPOSE_DETECTOR_ID,
  dockerComposeDetector,
} from "./docker-compose.ts";
export { createGoDetector, GO_DETECTOR_ID, goDetector } from "./go.ts";
export {
  INFRA_MAP_YAML_DETECTOR_ID,
  infraMapYamlDetector,
  OVERRIDE_FILE,
  OVERRIDE_PRIORITY,
} from "./infra-map-yaml.ts";
export {
  createManifestDetector,
  MANIFEST_DETECTOR_PRIORITY,
  type ManifestSpec,
} from "./manifest-detector.ts";
export {
  DOTNET_SPEC,
  dotnetDetector,
  JVM_SPEC,
  jvmDetector,
  PHP_SPEC,
  phpDetector,
  RUBY_SPEC,
  rubyDetector,
  RUST_SPEC,
  rustDetector,
} from "./manifests.ts";
export {
  createPackageJsonDetector,
  PACKAGE_JSON_DETECTOR_ID,
  packageJsonDetector,
} from "./package-json.ts";
export { createPythonDetector, PYTHON_DETECTOR_ID, pythonDetector } from "./python.ts";
export type {
  DetectContext,
  Detector,
  DetectorResult,
  DetectorWarning,
  HostAlias,
  NodeDraft,
  NodePatch,
} from "./types.ts";

export const DEFAULT_DETECTORS: readonly Detector[] = [
  dockerComposeDetector,
  dotnetDetector,
  goDetector,
  infraMapYamlDetector,
  jvmDetector,
  packageJsonDetector,
  phpDetector,
  pythonDetector,
  rubyDetector,
  rustDetector,
];
