/**
 * Lectura de YAML del repo analizado (ADR-015, E1). Es entrada no confiable (ADR-009):
 * - Esquema `core` de YAML 1.2, sin tags propios ni claves de fusión (`<<`).
 * - Un tag desconocido (ej. `!!js/function`), una clave repetida o varios documentos rechazan
 *   el archivo entero: mejor nada que una interpretación dudosa.
 * - Se limita el número de alias, para que una "bomba de alias" no multiplique la memoria.
 * - Antes de interpretarlo se limitan los niveles y las claves por mapa: `yaml` recorre los niveles con
 *   recursión y compara cada clave con todas las anteriores, y un archivo pequeño podría ocupar el
 *   proceso muchos segundos o agotar la pila.
 * - Nunca se propaga el mensaje de error: puede citar el contenido.
 */
import {
  type DocumentOptions,
  Lexer,
  parseDocument,
  type ParseOptions,
  Parser,
  type SchemaOptions,
} from "yaml";

/** Alias máximos al convertir a JS. Los archivos que leemos no los necesitan. */
export const YAML_MAX_ALIAS_COUNT = 50;

/** Niveles y claves por mapa. Los archivos que leemos quedan muy por debajo. */
export const YAML_MAX_DEPTH = 100;
export const YAML_MAX_KEYS = 2000;

/** También las usa quien cambia un archivo (`edit.ts`). */
export const YAML_PARSE_OPTIONS: ParseOptions & DocumentOptions & SchemaOptions = {
  version: "1.2",
  schema: "core",
  customTags: [],
  merge: false,
  uniqueKeys: true,
  prettyErrors: false,
};

/** Si respeta los límites. Lee el texto por partes, sin recursión, y para en cuanto pasa de uno. */
function withinLimits(text: string): boolean {
  const parser = new Parser();
  for (const lexeme of new Lexer().lex(text)) {
    // Hay que consumir lo que devuelve para que avance; aquí solo importa qué queda abierto.
    Array.from(parser.next(lexeme));
    if (parser.stack.length > YAML_MAX_DEPTH) return false;
    const open = parser.stack.at(-1);
    if (
      (open?.type === "block-map" || open?.type === "flow-collection") &&
      open.items.length > YAML_MAX_KEYS
    ) {
      return false;
    }
  }
  return true;
}

/** El contenido como valor JS, o `undefined` si no es YAML válido bajo estas reglas. */
export function parseYaml(text: string): unknown {
  try {
    if (!withinLimits(text)) return undefined;
    const document = parseDocument(text, YAML_PARSE_OPTIONS);
    if (document.errors.length > 0 || document.warnings.length > 0) return undefined;
    return document.toJS({ maxAliasCount: YAML_MAX_ALIAS_COUNT });
  } catch {
    // Bomba de alias u otro fallo: el archivo se ignora.
    return undefined;
  }
}
