/**
 * Cambios que arreglan un aviso (ADR-061). El analizador los calcula en un proceso aislado y la API los
 * aplica, así que esta lista cerrada es lo único que la API puede escribir en el código de un cliente.
 */

/** Cambio de un valor ya escrito. Posiciones en el texto, como las de `slice`. */
export interface Patch {
  start: number;
  end: number;
  text: string;
}

/** Cada valor y el contrario. */
const OPPOSITES: ReadonlyMap<string, string> = new Map([
  ["false", "true"],
  ["true", "false"],
  ["False", "True"],
  ["0", "1"],
  ['"0"', '"1"'],
  ["'0'", "'1'"],
]);

/** El valor por el que se cambia `value`, si se sabe. */
export function oppositeOf(value: string): string | undefined {
  return OPPOSITES.get(value);
}

/** Aplica los cambios. Nada si no van en orden, se solapan o alguno no es de la lista. */
export function applyPatches(text: string, patches: readonly Patch[]): string | undefined {
  let out = "";
  let from = 0;
  for (const patch of patches) {
    if (patch.start < from || oppositeOf(text.slice(patch.start, patch.end)) !== patch.text) {
      return undefined;
    }
    out += text.slice(from, patch.start) + patch.text;
    from = patch.end;
  }
  return out + text.slice(from);
}
