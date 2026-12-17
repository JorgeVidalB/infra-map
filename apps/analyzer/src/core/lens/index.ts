/**
 * Lentes que usa `analyze` por defecto (ADR-028, ADR-029, ADR-031 y ADR-040). Corren tras los
 * detectores.
 */
import { communicationLens } from "./communication/communication.ts";
import { dataLens } from "./data/data.ts";
import { deploymentLens } from "./deployment/deployment.ts";
import { footprintsLens } from "./footprints/footprints.ts";
import { securityLens } from "./security/security.ts";
import type { Lens } from "./types.ts";

export {
  COMMUNICATION_LENS_ID,
  communicationLens,
  createCommunicationLens,
} from "./communication/communication.ts";
export { createDataLens, DATA_LENS_ID, dataLens } from "./data/data.ts";
export {
  createDeploymentLens,
  DEPLOYMENT_LENS_ID,
  deploymentLens,
} from "./deployment/deployment.ts";
export {
  createFootprintsLens,
  FOOTPRINTS_LENS_ID,
  footprintsLens,
} from "./footprints/footprints.ts";
export {
  createSecurityLens,
  MAX_SECRETS_PER_FILE,
  SECURITY_LENS_ID,
  securityLens,
} from "./security/security.ts";
export type { Lens, LensContext, LensResult } from "./types.ts";

export const DEFAULT_LENSES: readonly Lens[] = [
  communicationLens,
  dataLens,
  deploymentLens,
  footprintsLens,
  securityLens,
];
