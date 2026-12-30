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
  isMap,
  isScalar,
  Lexer,
  parseAllDocuments,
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

/** Un valor suelto de un YAML: su ruta de claves, y dónde empieza en el texto. */
export interface YamlEntry {
  path: readonly string[];
  value: string;
  offset: number;
  /** Número del documento, si el archivo tiene varios (`---`). */
  document: number;
}

/** Los textos y números de un YAML con uno o varios documentos, con los mismos límites. Nunca sigue un alias. */
export function yamlEntries(text: string): YamlEntry[] {
  const entries: YamlEntry[] = [];
  const collect = (node: unknown, path: readonly string[], document: number): void => {
    if (isMap(node)) {
      for (const { key, value } of node.items) {
        const name: unknown = isScalar(key) ? key.value : key;
        if (typeof name === "string") collect(value, [...path, name], document);
      }
    }
    if (!isScalar(node) || !node.range) return;
    if (typeof node.value !== "string" && typeof node.value !== "number") return;
    entries.push({ path, value: String(node.value), offset: node.range[0], document });
  };
  try {
    if (!withinLimits(text)) return [];
    const documents = parseAllDocuments(text, YAML_PARSE_OPTIONS);
    if (!Array.isArray(documents)) return [];
    for (const [i, document] of documents.entries()) {
      if (document.errors.length === 0) collect(document.contents, [], i);
    }
    return entries;
  } catch {
    return [];
  }
}
