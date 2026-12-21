/**
 * Detección de tecnologías (ADR-013): interfaz `TechCatalog` y su implementación actual.
 */
export {
  isDockerImageName,
  isNpmName,
  isPythonName,
  normalizePythonName,
  MAX_DEPENDENCY_NAMES,
  sanitizeDependencyNames,
  type DependencyEcosystem,
  type Ecosystem,
  type TechCatalog,
  type TechInfo,
  type TechMatch,
} from "./catalog.ts";
export { inferContainerKind, type ContainerKind } from "./kind.ts";
export { loadStackAnalyserCatalog } from "./stack-analyser.ts";
