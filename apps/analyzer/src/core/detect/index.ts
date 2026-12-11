/**
 * Detectores que usa `analyze` por defecto. Se agregan a partir de la tarea 3.2.
 */
import { dockerComposeDetector } from "./docker-compose.ts";
import { packageJsonDetector } from "./package-json.ts";
import { pythonDetector } from "./python.ts";
import type { Detector } from "./types.ts";

export {
  createDockerComposeDetector,
  DOCKER_COMPOSE_DETECTOR_ID,
  dockerComposeDetector,
} from "./docker-compose.ts";
export {
  createPackageJsonDetector,
  PACKAGE_JSON_DETECTOR_ID,
  packageJsonDetector,
} from "./package-json.ts";
export { createPythonDetector, PYTHON_DETECTOR_ID, pythonDetector } from "./python.ts";
export type { DetectContext, Detector, DetectorResult, NodeDraft } from "./types.ts";

export const DEFAULT_DETECTORS: readonly Detector[] = [
  dockerComposeDetector,
  packageJsonDetector,
  pythonDetector,
];
