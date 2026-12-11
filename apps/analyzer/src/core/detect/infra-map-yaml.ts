/**
 * Detector `infra-map-yaml`: el override del usuario (tarea 3.6, ADR-019).
 *
 * - H1: solo lee `.infra-map.yaml` en la raíz. Si existe `.infra-map.yml`, avisa de que no se lee.
 * - H2/H3: corrige nodos detectados (campos parciales), crea nodos nuevos (con `kind` y `name`),
 *   añade aristas y oculta nodos. Prioridad 1000: gana a todos los detectores automáticos, y su
 *   `module` sí pisa un tipo concreto.
 * - H4/H5: formato estricto y filtro de secretos en `parseOverride`; los avisos dicen la posición
 *   de la entrada, nunca su contenido.
 */
import { parseOverride } from "../manifest/override.ts";
import type { Detector, DetectorWarning, NodePatch } from "./types.ts";

export const INFRA_MAP_YAML_DETECTOR_ID = "infra-map-yaml";
/** Prioridad del override del usuario (ADR-012): por encima de cualquier detector automático. */
export const OVERRIDE_PRIORITY = 1000;
export const OVERRIDE_FILE = ".infra-map.yaml";
/** Extensión alternativa que no se lee (H1): se avisa para que el usuario la renombre. */
const IGNORED_ALTERNATIVE = ".infra-map.yml";

export const infraMapYamlDetector: Detector = {
  id: INFRA_MAP_YAML_DETECTOR_ID,
  priority: OVERRIDE_PRIORITY,
  async detect({ repo }) {
    const warnings: DetectorWarning[] = [];
    if (repo.has(IGNORED_ALTERNATIVE)) {
      warnings.push({
        message: `no se lee; el nombre admitido es ${OVERRIDE_FILE}`,
        path: IGNORED_ALTERNATIVE,
      });
    }
    if (!repo.has(OVERRIDE_FILE)) return { warnings };
    const read = await repo.readText(OVERRIDE_FILE);
    // El lector ya dejó su propia advertencia (tamaño, presupuesto…).
    if (!read.ok) return { warnings };

    const parsed = parseOverride(read.text);
    if (!parsed.ok) {
      warnings.push({ message: `se ignora: ${parsed.reason}`, path: OVERRIDE_FILE });
      return { warnings };
    }
    for (const problem of parsed.problems) warnings.push({ message: problem, path: OVERRIDE_FILE });

    const patches: NodePatch[] = parsed.nodes;
    return { patches, edges: parsed.edges, hide: parsed.hide, warnings };
  },
};
