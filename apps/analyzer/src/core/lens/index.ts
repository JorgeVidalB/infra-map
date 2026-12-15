/** Lentes que usa `analyze` por defecto (ADR-028, ADR-029). Corren después de los detectores. */
import { communicationLens } from "./communication/communication.ts";
import { securityLens } from "./security/security.ts";
import type { Lens } from "./types.ts";

export {
  COMMUNICATION_LENS_ID,
  communicationLens,
  createCommunicationLens,
} from "./communication/communication.ts";
export {
  createSecurityLens,
  MAX_SECRETS_PER_FILE,
  SECURITY_LENS_ID,
  securityLens,
} from "./security/security.ts";
export type { Lens, LensContext, LensResult } from "./types.ts";

export const DEFAULT_LENSES: readonly Lens[] = [communicationLens, securityLens];
