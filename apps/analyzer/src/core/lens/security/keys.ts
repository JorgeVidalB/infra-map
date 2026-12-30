/**
 * De dónde sale una clave (ADR-067): sigue una expresión hasta el texto escrito en el código, por las
 * constantes y variables del mismo archivo, en los nueve lenguajes.
 *
 * - `fixed`: la clave es siempre ese texto. `fallback`: solo si falta la variable de entorno.
 * - Un nombre cuenta si todos sus valores en el archivo están escritos en él. Con un parámetro que se llama
 *   igual, una suma o un valor que no se entiende, no se sabe: no se avisa.
 * - El texto de la clave nunca sale de aquí: solo se devuelve su nodo, para saber la línea.
 */
import type { SyntaxNode } from "../../code/parser.ts";
import type { RepoFile } from "../../repo/reader.ts";
import { NON_APP_DIRS } from "../../workspace/workspace.ts";
import { isPlainString, literalText, unquote } from "../syntax.ts";
import { isTemplateFile } from "./files.ts";

export interface WrittenKey {
  kind: "fixed" | "fallback";
  /** El literal. */
  node: SyntaxNode;
}

/** Pasos que se siguen como mucho desde el uso hasta el literal. */
const MAX_STEPS = 8;

/** Texto de una llamada que se mira para saber qué hace. */
const MAX_CALLEE = 200;

/** Nodos que solo envuelven otro: `(x)`, `x as T`, `x!`, `&x`, un argumento, `[]byte(x)`. */
const WRAPPERS: ReadonlySet<string> = new Set([
  "argument",
  "as_expression",
  "block_body",
  "expression_list",
  "non_null_expression",
  "parenthesized_expression",
  "reference_expression",
  "satisfies_expression",
  "value_argument",
]);

/** Operadores que dan el segundo valor si falta el primero. */
const FALLBACK_OPERATORS: ReadonlySet<string> = new Set(["||", "??", "or", "?:"]);
const OPERATIONS: ReadonlySet<string> = new Set([
  "binary",
  "binary_expression",
  "boolean_operator",
  "conditional_expression",
]);

const NAMES: ReadonlySet<string> = new Set([
  "class_variable",
  "constant",
  "identifier",
  "instance_variable",
  "name",
  "shorthand_property_identifier",
  "variable_name",
]);

const MEMBERS: ReadonlySet<string> = new Set([
  "attribute",
  "class_constant_access_expression",
  "field_access",
  "field_expression",
  "member_access_expression",
  "member_expression",
  "navigation_expression",
  "scope_resolution",
  "scoped_identifier",
  "scoped_property_access_expression",
]);

/** La propia clase u objeto. */
const SELF: ReadonlySet<string> = new Set(["$this", "Self", "cls", "self", "static", "this"]);

const CALLS: ReadonlySet<string> = new Set([
  "call",
  "call_expression",
  "function_call_expression",
  "invocation_expression",
  "method_invocation",
]);

/** Conversiones de un texto a bytes, y otras que no lo cambian: el valor es el objeto de la llamada. */
const FROM_OBJECT: ReadonlySet<string> = new Set([
  "as_bytes",
  "as_ref",
  "clone",
  "encode",
  "freeze",
  "getBytes",
  "into",
  "toByteArray",
  "toString",
  "to_owned",
  "to_string",
  "trim",
]);

/** Lo mismo, con el valor en el primer argumento. */
const FROM_ARGUMENT = new RegExp(
  [
    String.raw`^Buffer\.from$`,
    String.raw`^new TextEncoder\(\)\.encode$`,
    String.raw`(?:^|\.)createSecretKey$`,
    String.raw`(?:^|\.)hmacShaKeyFor$`,
    String.raw`\.GetBytes$`,
    String.raw`(?:^|\.)FromBase64String$`,
    String.raw`^Decoders\.\w+\.decode$`,
    String.raw`(?:^|\.)b64decode$`,
    String.raw`^base64_decode$`,
  ].join("|"),
);

/** Lee el entorno o la configuración: `getenv`, `os.environ.get`, `ENV.fetch`, `config`. */
const READS_ENV = /env|config/i;

const DECLARED_TYPES = [
  "class",
  "class_declaration",
  "class_definition",
  "enum_item",
  "module",
  "object_declaration",
  "struct_item",
];

const PARAMETER_LISTS: ReadonlySet<string> = new Set([
  "function_value_parameters",
  "lambda_parameters",
]);

/** Declaraciones y asignaciones: tipo de nodo → campos del nombre y del valor. */
const DEFINITIONS: Readonly<Record<string, readonly [name: string, value: string]>> = {
  assignment: ["left", "right"],
  assignment_expression: ["left", "right"],
  assignment_statement: ["left", "right"],
  const_element: ["name", "value"],
  const_item: ["name", "value"],
  const_spec: ["name", "value"],
  field_definition: ["property", "value"],
  let_declaration: ["pattern", "value"],
  property_declaration: ["name", "value"],
  property_element: ["name", "default_value"],
  public_field_definition: ["name", "value"],
  short_var_declaration: ["left", "right"],
  static_item: ["name", "value"],
  var_spec: ["name", "value"],
  variable_declarator: ["name", "value"],
};

/** Cambian un valor sin sustituirlo (`x += y`, `x ||= y`): después no se sabe cuál es. */
const UPDATES = [
  "augmented_assignment",
  "augmented_assignment_expression",
  "compound_assignment_expr",
  "operator_assignment",
];

const NAME_NODES = [
  "constant",
  "identifier",
  "instance_variable",
  "name",
  "property_identifier",
  "shorthand_property_identifier_pattern",
];

const children = (node: SyntaxNode): SyntaxNode[] =>
  node.namedChildren.filter(
    (child) => child !== null && !child.type.includes("comment"),
  ) as SyntaxNode[];

/** `$x`, `@x` y `#x` son el campo `x`. */
const plainName = (text: string) => text.replace(/^(?:\$|@@?|#)/, "");

/** Una clave pública o un certificado se pueden enseñar. */
const isPublic = (text: string) =>
  /^\s*-----BEGIN (?:[A-Z]+ )?(?:PUBLIC KEY|CERTIFICATE)-----/.test(text);

/** Las claves escritas en un archivo. Lee sus declaraciones una vez, y solo si hacen falta. */
export class KeyFinder {
  readonly #root: SyntaxNode;
  /** Nombre → valores que toma. `undefined`: uno que no se entiende. */
  #values: Map<string, (SyntaxNode | undefined)[]> | undefined;
  #types: ReadonlySet<string> = new Set();

  constructor(root: SyntaxNode) {
    this.#root = root;
  }

  /** La clave escrita que da `node`, si se sabe con seguridad. */
  find(node: SyntaxNode, steps = MAX_STEPS): WrittenKey | undefined {
    if (steps === 0) return undefined;
    const next = (inner: SyntaxNode | null | undefined) =>
      inner ? this.find(inner, steps - 1) : undefined;
    if (isPlainString(node)) {
      const text = literalText(node) ?? "";
      return text === "" || isPublic(text) ? undefined : { kind: "fixed", node };
    }
    if (WRAPPERS.has(node.type)) return next(children(node)[0]);
    if (node.type === "type_conversion_expression") return next(node.childForFieldName("operand"));
    // `secret: ["nueva", "vieja"]`: basta una.
    if (node.type === "array") {
      return children(node)
        .map(next)
        .find((key) => key !== undefined);
    }
    if (OPERATIONS.has(node.type)) return this.#operation(node, next);
    if (CALLS.has(node.type)) return this.#call(node, next);
    if (NAMES.has(node.type)) {
      return isParameter(node) ? undefined : this.#named(plainName(node.text), next);
    }
    if (MEMBERS.has(node.type)) return this.#member(node, next);
    return undefined;
  }

  /** La clave escrita en la opción `key` de un objeto, escrito ahí o en una constante. */
  option(node: SyntaxNode, key: string): WrittenKey | undefined {
    const object = node.type === "object" ? node : this.#object(node.text);
    const value = object && optionOf(object, key);
    return value && this.find(value);
  }

  #operation(node: SyntaxNode, next: Next): WrittenKey | undefined {
    const operators = node.children.filter((child) => child !== null && !child.isNamed);
    const text = operators.map((child) => child?.text).join("");
    if (!FALLBACK_OPERATORS.has(text)) return undefined;
    const [left, right] = [children(node)[0], children(node).at(-1)];
    return next(left) ?? asFallback(next(right));
  }

  #call(node: SyntaxNode, next: Next): WrittenKey | undefined {
    const list = children(node).find((child) =>
      /^(?:value_)?arguments$|^argument_list$/.test(child.type),
    );
    const args = list ? children(list) : [];
    const end = (list ?? node).startIndex - node.startIndex;
    const callee = node.text
      .slice(0, list ? end : undefined)
      .slice(-MAX_CALLEE)
      .trim();
    const name = /(\w+)$/.exec(callee)?.[1] ?? "";
    const object = objectOf(node);
    if (FROM_ARGUMENT.test(callee)) return next(args[0]);
    if (object && FROM_OBJECT.has(name)) return next(object);
    if (!READS_ENV.test(callee)) return undefined;
    // `env::var("K").unwrap_or("x")`, `.unwrap_or_else(|_| "x".into())`
    if (/^unwrap_or(?:_else)?$/.test(name)) {
      const [value] = args;
      const body = value?.type === "closure_expression" ? value.childForFieldName("body") : value;
      return asFallback(next(body));
    }
    const block = node.childForFieldName("block")?.childForFieldName("body");
    if (block) return asFallback(next(block));
    // `getenv("K", "x")`, `ENV.fetch("K", "x")`, `config("K", default="x")`
    const [variable, value] = args.map(argumentValue);
    return variable && isPlainString(variable) ? asFallback(next(value)) : undefined;
  }

  #member(node: SyntaxNode, next: Next): WrittenKey | undefined {
    const name = children(node).at(-1);
    if (!name) return undefined;
    const object = node.text
      .slice(0, name.startIndex - node.startIndex)
      .replace(/(?:\.|\?\.|->|::)$/, "");
    if (SELF.has(object) || this.#isType(object)) return this.#named(plainName(name.text), next);
    const path = `${object}.${name.text}`;
    const literal = this.#object(object);
    const value = literal && optionOf(literal, name.text);
    const later = this.#definitions().get(path) ?? [];
    return written([...(value ? [value] : []), ...later], next);
  }

  #named(name: string, next: Next): WrittenKey | undefined {
    return written(this.#definitions().get(name) ?? [], next);
  }

  /** El objeto literal que es siempre el valor de un nombre. */
  #object(name: string): SyntaxNode | undefined {
    const values = this.#definitions().get(name) ?? [];
    const [value] = values;
    const inner = value?.type === "as_expression" ? children(value)[0] : value;
    return values.length === 1 && inner?.type === "object" ? inner : undefined;
  }

  #isType(name: string): boolean {
    this.#definitions();
    return this.#types.has(name);
  }

  #definitions(): ReadonlyMap<string, readonly (SyntaxNode | undefined)[]> {
    if (this.#values) return this.#values;
    const values = new Map<string, (SyntaxNode | undefined)[]>();
    this.#values = values;
    this.#types = new Set(
      this.#root
        .descendantsOfType(DECLARED_TYPES)
        .map((type) => type?.childForFieldName("name")?.text ?? ""),
    );
    const add = (name: string, value: SyntaxNode | undefined) =>
      values.set(name, [...(values.get(name) ?? []), value]);
    for (const node of this.#root.descendantsOfType(Object.keys(DEFINITIONS))) {
      if (node) this.#define(node, add);
    }
    for (const node of this.#root.descendantsOfType(UPDATES)) {
      const target = node?.childForFieldName("left");
      if (target) this.#assign(target, undefined, add);
    }
    for (const node of this.#root.descendantsOfType("function_call_expression")) {
      if (!node || node.childForFieldName("function")?.text !== "define") continue;
      const [name, value] = children(node.childForFieldName("arguments") ?? node).map(
        argumentValue,
      );
      const text = name && literalText(name);
      if (text) add(text, value);
    }
    return values;
  }

  #define(node: SyntaxNode, add: Add): void {
    const [nameField, valueField] = DEFINITIONS[node.type]!;
    const named = children(node);
    // Kotlin, y las constantes de PHP y C#, no tienen todos los campos.
    const target =
      node.childForFieldName(nameField) ??
      named.find((child) => child.type === "variable_declaration") ??
      (node.type === "const_element" ? named[0] : undefined);
    if (!target) return;
    const last = named.at(-1);
    const value =
      node.childForFieldName(valueField) ??
      (last && last.id !== target.id && last.startIndex > target.endIndex ? last : undefined);
    // Sin valor (`let x;`, `String x;`) solo se declara: cuenta lo que se le asigne.
    if (!value || value.type === "accessor_list") return;
    if (
      node.type === "const_spec" ||
      node.type === "var_spec" ||
      target.type === "expression_list"
    ) {
      const names =
        target.type === "expression_list" ? children(target) : node.childrenForFieldName(nameField);
      const list = value.type === "expression_list" ? children(value) : [value];
      for (const [i, name] of names.filter((child) => child?.isNamed).entries()) {
        if (name) this.#assign(name, names.length === list.length ? list[i] : undefined, add);
      }
      return;
    }
    const isPlain =
      !node.type.startsWith("assignment") ||
      node.children.some((child) => child?.type === "=" || child?.text === "=");
    this.#assign(target, isPlain ? value : undefined, add);
  }

  #assign(target: SyntaxNode, value: SyntaxNode | undefined, add: Add): void {
    if (target.type === "variable_declaration") {
      const [name] = children(target);
      if (name) add(plainName(name.text), value);
      return;
    }
    if (NAMES.has(target.type) || target.type.endsWith("property_identifier")) {
      add(plainName(target.text), value);
      return;
    }
    if (MEMBERS.has(target.type)) {
      const name = children(target).at(-1);
      if (!name) return;
      const object = target.text
        .slice(0, name.startIndex - target.startIndex)
        .replace(/(?:\.|->|::)$/, "");
      const isOwn = SELF.has(object) || this.#types.has(object);
      add(isOwn ? plainName(name.text) : `${object}.${name.text}`, value);
      return;
    }
    // `const { a } = x`, `a, b = …`, `config["a"] = …`: no se sabe qué vale cada nombre.
    for (const name of target.descendantsOfType(NAME_NODES)) {
      if (name) add(plainName(name.text), undefined);
    }
  }
}

type Next = (node: SyntaxNode | null | undefined) => WrittenKey | undefined;
type Add = (name: string, value: SyntaxNode | undefined) => void;

const asFallback = (key: WrittenKey | undefined): WrittenKey | undefined =>
  key && { kind: "fallback", node: key.node };

/** La clave, si todos los valores están escritos. Con alguno de reserva, es de reserva. */
function written(values: readonly (SyntaxNode | undefined)[], next: Next): WrittenKey | undefined {
  const keys = values.map(next);
  if (keys.includes(undefined)) return undefined;
  return keys.find((key) => key?.kind === "fallback") ?? keys[0];
}

/** El objeto de una llamada: `x` en `x.getBytes()`. */
function objectOf(call: SyntaxNode): SyntaxNode | undefined {
  const direct = call.childForFieldName("object") ?? call.childForFieldName("receiver");
  if (direct) return direct;
  const callee = call.childForFieldName("function") ?? children(call)[0];
  return callee && MEMBERS.has(callee.type) ? children(callee)[0] : undefined;
}

/** El valor de un argumento, también con nombre (`default="x"`). */
function argumentValue(node: SyntaxNode): SyntaxNode | undefined {
  if (node.type === "keyword_argument") {
    const isDefault = node.childForFieldName("name")?.text === "default";
    return isDefault ? (node.childForFieldName("value") ?? undefined) : undefined;
  }
  return WRAPPERS.has(node.type) ? children(node).at(-1) : node;
}

function optionOf(object: SyntaxNode, key: string): SyntaxNode | undefined {
  for (const child of children(object)) {
    if (child.type === "shorthand_property_identifier" && child.text === key) return child;
    if (child.type !== "pair") continue;
    if (unquote(child.childForFieldName("key")?.text ?? "") !== key) continue;
    return child.childForFieldName("value") ?? undefined;
  }
  return undefined;
}

/** `true` si alguna función que contiene el nombre lo recibe como parámetro. */
function isParameter(name: SyntaxNode): boolean {
  for (let node = name.parent; node; node = node.parent) {
    const lists = [
      node.childForFieldName("parameters"),
      node.childForFieldName("parameter"),
      ...node.namedChildren.filter((child) => child && PARAMETER_LISTS.has(child.type)),
    ];
    for (const list of lists) {
      if (!list || list.id === name.id) continue;
      if (list.text === name.text) return true;
      if (list.descendantsOfType([...NAMES]).some((child) => child?.text === name.text))
        return true;
    }
  }
  return false;
}

/** Partes de un nombre que dicen que el archivo es una prueba o un ejemplo. */
const SAMPLE_WORDS =
  /(?:^|[._-])(?:tests?|testing|mocks?|fixtures?|examples?|samples?)(?=[._-]|$)/i;
/** Carpetas enteras de prueba o de ejemplo: `Api.Tests`, `examples`; no `realworld-example-app`. */
const SAMPLE_DIR =
  /(?:^|[._-])(?:tests?|testing|mocks?|fixtures?)(?=[._-]|$)|^(?:examples?|samples?)$/i;
/** En Java y Kotlin, lo que sigue es el nombre del paquete: `com/example` es código de la aplicación. */
const PACKAGE_DIRS = /(^|\/)src\/main\/(?:java|kotlin)(?:\/.*)?$/;
const DEVELOPMENT_WORDS = /(?:^|[._-])(?:dev|development|local)(?=[._-]|$)/i;

/** Un ejemplo o una prueba: su clave es falsa a propósito, y no se avisa. */
export function isSampleFile(file: Pick<RepoFile, "name" | "dir">): boolean {
  const dir = file.dir.replace(PACKAGE_DIRS, "$1src/main");
  return (
    isTemplateFile(file.name) ||
    SAMPLE_WORDS.test(file.name) ||
    dir.split("/").some((name) => NON_APP_DIRS.has(name) || SAMPLE_DIR.test(name))
  );
}

/** Configuración solo para desarrollar: `settings/dev.py`, `config.local.js`. */
export const isDevelopmentFile = (file: Pick<RepoFile, "name">): boolean =>
  DEVELOPMENT_WORDS.test(file.name);

/** Código dentro de `#[cfg(test)] mod …`, las pruebas de Rust. */
export function isInlineTest(node: SyntaxNode): boolean {
  for (let current: SyntaxNode | null = node; current; current = current.parent) {
    if (current.type !== "mod_item") continue;
    const attribute = current.previousNamedSibling;
    if (attribute?.type === "attribute_item" && /\bcfg\(test\)/.test(attribute.text)) return true;
  }
  return false;
}
