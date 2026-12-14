/**
 * Forma de un id de vista (tarea 4.3, ADR-023, N4): `root` o un id de nodo del contrato
 * (`ID_PATTERN`, como mucho `ID_MAX_LENGTH` caracteres). Y de un id de nodo (tarea 4.4, ADR-024):
 * lo mismo, salvo `root`, que el contrato reserva.
 *
 * El id llega de la URL o de un mensaje al worker: es entrada no confiable (ADR-009). Solo se usa
 * para buscar en un `Map`; nunca para construir rutas ni peticiones.
 */
import { ID_MAX_LENGTH, ID_PATTERN, ROOT_VIEW_ID } from "@infra-map/graph-schema/constants";

const VALID_ID = new RegExp(ID_PATTERN);

export function isViewId(value: unknown): value is string {
  return typeof value === "string" && value.length <= ID_MAX_LENGTH && VALID_ID.test(value);
}

export function isNodeId(value: unknown): value is string {
  return isViewId(value) && value !== ROOT_VIEW_ID;
}
