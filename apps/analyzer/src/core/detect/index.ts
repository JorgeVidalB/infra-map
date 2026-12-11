/**
 * Detectores que usa `analyze` por defecto. Se agregan a partir de la tarea 3.2.
 */
import { packageJsonDetector } from "./package-json.ts";
import type { Detector } from "./types.ts";

export {
  createPackageJsonDetector,
  PACKAGE_JSON_DETECTOR_ID,
  packageJsonDetector,
} from "./package-json.ts";
export type { DetectContext, Detector, DetectorResult, NodeDraft } from "./types.ts";

export const DEFAULT_DETECTORS: readonly Detector[] = [packageJsonDetector];
