/**
 * Núcleo del analizador (ADR-003): librería pura, sin I/O de consola.
 * La CLI y, en la fase 7, el worker la usan por igual.
 */
import { SCHEMA_VERSION } from "@infra-map/graph-schema";
import pkg from "../../package.json" with { type: "json" };

export { describeValidation } from "./validate.ts";

export interface VersionInfo {
  analyzer: string;
  schema: string;
}

export function getVersionInfo(): VersionInfo {
  return { analyzer: pkg.version, schema: SCHEMA_VERSION };
}
