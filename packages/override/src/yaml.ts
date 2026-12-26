/**
 * Lectura de YAML del repo analizado (ADR-015, E1). Es entrada no confiable (ADR-009):
 * - Esquema `core` de YAML 1.2, sin tags propios ni claves de fusión (`<<`).
 * - Un tag desconocido (ej. `!!js/function`), una clave repetida o varios documentos rechazan
 *   el archivo entero: mejor nada que una interpretación dudosa.
 * - `yaml` corta el anidamiento excesivo (≥2.8.3) y aquí se limita el número de alias, para que
 *   una "bomba de alias" no multiplique la memoria.
 * - Nunca se propaga el mensaje de error: puede citar el contenido.
 */
import { parseDocument, type DocumentOptions, type ParseOptions, type SchemaOptions } from "yaml";

/** Alias máximos al convertir a JS. Los archivos que leemos no los necesitan. */
export const YAML_MAX_ALIAS_COUNT = 50;

/** También las usa quien cambia un archivo (`edit.ts`). */
export const YAML_PARSE_OPTIONS: ParseOptions & DocumentOptions & SchemaOptions = {
  version: "1.2",
  schema: "core",
  customTags: [],
  merge: false,
  uniqueKeys: true,
  prettyErrors: false,
};

/** El contenido como valor JS, o `undefined` si no es YAML válido bajo estas reglas. */
export function parseYaml(text: string): unknown {
  try {
    const document = parseDocument(text, YAML_PARSE_OPTIONS);
    if (document.errors.length > 0 || document.warnings.length > 0) return undefined;
    return document.toJS({ maxAliasCount: YAML_MAX_ALIAS_COUNT });
  } catch {
    // Bomba de alias, anidamiento excesivo u otro fallo: el archivo se ignora.
    return undefined;
  }
}
