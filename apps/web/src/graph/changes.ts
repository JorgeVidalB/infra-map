/**
 * El historial de un proyecto (ADR-066): qué decir de cada mapa guardado. Las cuentas las guarda la API, contra el
 * mapa anterior.
 */
import type { ChangeCounts } from "@infra-map/graph-schema/compare";
import { count, type Health } from "./health.ts";

/** Un mapa guardado, sin su contenido. */
export interface SavedMap {
  id: string;
  createdAt: Date;
  commitSha: string | undefined;
  /** Con qué versión del analizador se hizo; sin valor en los de antes de guardarla. */
  analyzerVersion: string | undefined;
  report: Health["report"];
  /** Respecto al anterior; sin valor en el primero y en los de antes de guardarlo. */
  changes: ChangeCounts | undefined;
}

export const isUnchanged = ({ changes }: Pick<SavedMap, "changes">): boolean =>
  changes !== undefined && Object.values(changes).every((total) => total === 0);

/** Lo que cambió, en una línea. `renamed`: cuántas piezas solo cambiaron de nombre, si se sabe. */
export function changesText(changes: ChangeCounts, renamed = 0): string {
  const parts: [number, string, string][] = [
    [changes.nodesAdded, "pieza nueva", "piezas nuevas"],
    [changes.nodesRemoved, "pieza menos", "piezas menos"],
    [renamed, "pieza cambió de nombre", "piezas cambiaron de nombre"],
    [changes.nodesChanged - renamed, "pieza cambió", "piezas cambiaron"],
    [changes.edgesAdded, "conexión nueva", "conexiones nuevas"],
    [changes.edgesRemoved, "conexión menos", "conexiones menos"],
    [changes.problemsAdded, "aviso nuevo", "avisos nuevos"],
    [changes.problemsRemoved, "aviso menos", "avisos menos"],
  ];
  const some = parts.filter(([total]) => total > 0).map((part) => count(...part));
  return some.length === 0 ? "Sin cambios en el mapa" : some.join(", ");
}

/**
 * Si dos mapas se hicieron con las mismas reglas del analizador. Sin su huella (`+…`), un mapa de antes no lo dice.
 */
export function sameAnalyzer(a: string | undefined, b: string | undefined): boolean | undefined {
  if (!a?.includes("+") || !b?.includes("+")) return undefined;
  return a === b;
}
