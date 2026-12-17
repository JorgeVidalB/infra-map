/**
 * Núcleo del analizador (ADR-003): librería pura, sin I/O de consola.
 * La CLI y, en la fase 7, el worker la usan por igual.
 */
import { SCHEMA_VERSION } from "@infra-map/graph-schema";
import pkg from "../../package.json" with { type: "json" };

export { analyze, GENERATOR, type AnalyzeOptions, type AnalyzeResult } from "./analyze.ts";
export {
  createDockerComposeDetector,
  createPackageJsonDetector,
  DEFAULT_DETECTORS,
  dockerComposeDetector,
  infraMapYamlDetector,
  packageJsonDetector,
} from "./detect/index.ts";
export type {
  DetectContext,
  Detector,
  DetectorResult,
  DetectorWarning,
  NodeDraft,
  NodePatch,
} from "./detect/types.ts";
export {
  computeCoverage,
  countsForCoverage,
  coverageSummary,
  type CoverageInput,
} from "./report/coverage.ts";
export type { AnalysisWarning, WarningCode } from "./diagnostics.ts";
export { makeId, ROOT_ID } from "./ids.ts";
export { DEFAULT_LIMITS, resolveLimits, type Limits } from "./limits.ts";
export {
  DEFAULT_PUSH_TIMEOUT_SECONDS,
  MAX_PUSH_TIMEOUT_SECONDS,
  PushConfigError,
  pushGraph,
  resolvePushTarget,
  type PushResult,
  type PushTarget,
} from "./push/index.ts";
export { RepoAccessError, RepoReader, type ReadResult, type RepoFile } from "./repo/reader.ts";
export {
  loadStackAnalyserCatalog,
  type Ecosystem,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "./tech/index.ts";
export { describeValidation } from "./validate.ts";

export interface VersionInfo {
  analyzer: string;
  schema: string;
}

export function getVersionInfo(): VersionInfo {
  return { analyzer: pkg.version, schema: SCHEMA_VERSION };
}
