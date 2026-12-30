/**
 * De dónde sale una clave (ADR-067): sigue una expresión hasta el texto escrito en el código, por las
 * constantes y variables del mismo archivo, en los nueve lenguajes. Si viene de otro archivo (JavaScript,
 * TypeScript, Python y Go), dice de cuál: lo sigue `imported-keys.ts`.
 *
 * - `fixed`: la clave es siempre ese texto. `fallback`: solo si falta la variable de entorno.
 * - Un nombre cuenta si todos sus valores en el archivo están escritos en él. Con un parámetro que se llama
 *   igual, una suma o un valor que no se entiende, no se sabe: no se avisa.
 * - El texto de la clave nunca sale de aquí: solo se devuelve su nodo, para saber la línea.
 */
import type { Family } from "../../code/languages.ts";
import type { SyntaxNode } from "../../code/parser.ts";
import type { RepoFile } from "../../repo/reader.ts";
import { NON_APP_DIRS } from "../../workspace/workspace.ts";
import { isPlainString, literalText, unquote } from "../syntax.ts";
import { isTemplateFile } from "./files.ts";
import { children, readModule, SAME_PACKAGE, type ModuleNames } from "./modules.ts";

export interface WrittenKey {
  kind: "fixed" | "fallback";
  /** El literal. */
  node: SyntaxNode;
}

/** Una clave que viene de otro archivo. No guarda nodos: su árbol ya no existe cuando se sigue. */
export interface ImportedKey {
  kind: "imported";
  /** Módulos en los que puede estar, como los escribe el archivo. */
  modules: readonly string[];
  /** `["jwt", "secret"]`: qué se lee de lo que exporta. */
  path: readonly string[];
  isFallback: boolean;
  /** Línea de este archivo con la clave de reserva: `config.secret || "x"`. */
  fallbackLine?: number | undefined;
}

export type KeySource = WrittenKey | ImportedKey;

/** `missing`: el nombre o la opción no está. `undefined`: está y no se entiende. */
type Found = KeySource | "missing" | undefined;

/** Pasos que se siguen como mucho desde el uso hasta el literal, y en total: un nombre puede tener varios valores. */
const MAX_STEPS = 12;
const MAX_VISITS = 2000;

/** Texto de una llamada que se mira para saber qué hace. */
const MAX_CALLEE = 200;

/** Nodos que solo envuelven otro: `(x)`, `x as T`, `x!`, `&x`, un argumento, `[]byte(x)`. */
const WRAPPERS: ReadonlySet<string> = new Set([
  "argument",
  "as_expression",
  "block_body",
  "expression_list",
  "literal_element",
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
  "selector_expression",
]);

/** `config["jwt"]`. */
const SUBSCRIPTS: ReadonlySet<string> = new Set([
  "index_expression",
  "subscript",
  "subscript_expression",
]);

/** Objetos escritos en el código. */
const OBJECTS: ReadonlySet<string> = new Set(["dictionary", "literal_value", "object"]);
const SPREADS: ReadonlySet<string> = new Set(["dictionary_splat", "spread_element"]);

/** Devuelven el objeto que reciben. */
const SAME_OBJECT: ReadonlySet<string> = new Set(["Object.freeze", "defineConfig"]);

/** Una clase de pydantic toma cada campo del entorno si está: lo escrito es la reserva. */
const SETTINGS_CLASS = /\bBaseSettings\b/;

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

/** `$x`, `@x` y `#x` son el campo `x`. */
const plainName = (text: string) => text.replace(/^(?:\$|@@?|#)/, "");

/** Una clave pública o un certificado se pueden enseñar. */
const isPublic = (text: string) =>
  /^\s*-----BEGIN (?:[A-Z]+ )?(?:PUBLIC KEY|CERTIFICATE)-----/.test(text);

/** Valor de un nombre: `path` dentro de `node` (`const { a } = b` da `a` con `["a"]` dentro de `b`). */
interface Value {
  node: SyntaxNode;
  path: readonly string[];
}

/** Las claves escritas en un archivo. Lee sus declaraciones una vez, y solo si hacen falta. */
export class KeyFinder {
  readonly #root: SyntaxNode;
  readonly #family: Family;
  /** Nombre (`a`, `a.b`) → valores que toma. `undefined`: uno que no se entiende. */
  #values: Map<string, (Value | undefined)[]> | undefined;
  /** Clases y módulos declarados: nombre → si toma sus campos del entorno. */
  #types: ReadonlyMap<string, boolean> = new Map();
  #module: ModuleNames | undefined;
  #visits = 0;

  constructor(root: SyntaxNode, family: Family) {
    this.#root = root;
    this.#family = family;
  }

  /** La clave que da `node`, si se sabe con seguridad. */
  find(node: SyntaxNode): KeySource | undefined {
    this.#visits = 0;
    return known(this.#at(node, [], MAX_STEPS));
  }

  /** La clave escrita en la opción `key` de un objeto, escrito ahí o en una constante. */
  option(node: SyntaxNode, key: string): KeySource | undefined {
    this.#visits = 0;
    return known(this.#at(node, [key], MAX_STEPS));
  }

  /** La clave que otro archivo lee de este: `["jwt", "secret"]`. */
  exported(path: readonly string[]): Found {
    this.#visits = 0;
    if (this.#family !== "js") return this.#has(path) ? this.#lookup(path, MAX_STEPS) : "missing";
    const [name, ...rest] = path;
    const inner = name === "default" ? rest : path;
    // `module.exports = …`, `module.exports.a = …` y `exports.a = …`
    for (const root of [["module", "exports"], ["exports"]]) {
      const full = [...root, ...inner];
      if (this.#isDefined(full, root.length)) return this.#lookup(full, MAX_STEPS);
    }
    if (name === undefined) return "missing";
    const { exports, defaultExport, exportStars } = this.#names();
    if (name === "default" && defaultExport) return this.#at(defaultExport, rest, MAX_STEPS);
    const exported = exports.get(name);
    if (exported?.module !== undefined) {
      return importedKey([exported.module], [...exported.path, ...rest]);
    }
    const local = [...(exported?.path ?? [name]), ...rest];
    if (this.#has(local)) return this.#lookup(local, MAX_STEPS);
    return exportStars.length > 0 ? importedKey(exportStars, path) : "missing";
  }

  #at(node: SyntaxNode, path: readonly string[], steps: number): Found {
    this.#visits++;
    if (steps === 0 || this.#visits > MAX_VISITS) return undefined;
    const into = (inner: SyntaxNode | null | undefined, more: readonly string[] = path) =>
      inner ? this.#at(inner, more, steps - 1) : undefined;
    if (WRAPPERS.has(node.type)) return into(children(node)[0]);
    // `&Config{…}` de Go.
    if (node.type === "unary_expression" && node.text.startsWith("&")) {
      return into(node.childForFieldName("operand"));
    }
    if (node.type === "composite_literal") return into(node.childForFieldName("body"));
    if (NAMES.has(node.type) || SELF.has(node.text)) {
      if (!SELF.has(node.text) && isParameter(node)) return undefined;
      return this.#lookup([node.text, ...path], steps);
    }
    if (MEMBERS.has(node.type)) {
      const parts = children(node);
      const [object] = parts;
      const name = parts.at(-1);
      return object && name && parts.length > 1 ? into(object, [name.text, ...path]) : undefined;
    }
    if (SUBSCRIPTS.has(node.type)) {
      const [object, index] = children(node);
      if (!object || !index || !isPlainString(index)) return undefined;
      return into(object, [literalText(index) ?? "", ...path]);
    }
    if (CALLS.has(node.type)) return this.#call(node, path, steps, into);
    if (node.type === "new_expression") {
      return this.#member(node.childForFieldName("constructor")?.text ?? "", path, steps);
    }
    const [key, ...rest] = path;
    if (key !== undefined) {
      if (!OBJECTS.has(node.type)) return undefined;
      const value = optionOf(node, key);
      return value === "missing" ? "missing" : into(value, rest);
    }
    if (isPlainString(node)) {
      const text = literalText(node) ?? "";
      return text === "" || isPublic(text) ? undefined : { kind: "fixed", node };
    }
    if (node.type === "type_conversion_expression") return into(node.childForFieldName("operand"));
    // `secret: ["nueva", "vieja"]`: basta una.
    if (node.type === "array") {
      return children(node)
        .map((item) => known(into(item)))
        .find((item) => item !== undefined);
    }
    return OPERATIONS.has(node.type) ? this.#operation(node, into) : undefined;
  }

  #operation(node: SyntaxNode, into: Into): Found {
    const operators = node.children.filter((child) => child !== null && !child.isNamed);
    const text = operators.map((child) => child?.text).join("");
    if (!FALLBACK_OPERATORS.has(text)) return undefined;
    const left = known(into(children(node)[0]));
    if (left && left.kind !== "imported") return left;
    const right = asFallback(known(into(children(node).at(-1))));
    if (!left) return right;
    const isWritten = right !== undefined && right.kind !== "imported";
    return isWritten ? { ...left, fallbackLine: lineOf(right.node) } : left;
  }

  #call(node: SyntaxNode, path: readonly string[], steps: number, into: Into): Found {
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
    if (callee === "require" && this.#family === "js") {
      const module = args[0] && isPlainString(args[0]) ? literalText(args[0]) : undefined;
      return module === undefined ? undefined : importedKey([module], path);
    }
    if (SAME_OBJECT.has(callee)) return into(args[0]);
    // `Settings().secret`
    if (path.length > 0) return this.#member(callee, path, steps);
    const object = objectOf(node);
    if (FROM_ARGUMENT.test(callee)) return into(args[0]);
    if (object && FROM_OBJECT.has(name)) return into(object);
    if (!READS_ENV.test(callee)) return undefined;
    // `env::var("K").unwrap_or("x")`, `.unwrap_or_else(|_| "x".into())`
    if (/^unwrap_or(?:_else)?$/.test(name)) {
      const [value] = args;
      const body = value?.type === "closure_expression" ? value.childForFieldName("body") : value;
      return asFallback(known(into(body)));
    }
    const block = node.childForFieldName("block")?.childForFieldName("body");
    if (block) return asFallback(known(into(block)));
    // `getenv("K", "x")`, `ENV.fetch("K", "x")`, `config("K", default="x")`
    const [variable, value] = args.map(argumentValue);
    return variable && isPlainString(variable) ? asFallback(known(into(value))) : undefined;
  }

  /** Un campo de una clase declarada en el archivo. */
  #member(type: string, path: readonly string[], steps: number): Found {
    this.#definitions();
    const isSettings = this.#types.get(type);
    if (isSettings === undefined || path.length === 0) return undefined;
    const found = this.#lookup(path, steps - 1, false);
    return isSettings && found !== "missing" ? asFallback(found) : found;
  }

  /** El valor de `a.b.c`: lo que se asigna a cada parte, o de dónde se importa la primera. */
  #lookup(names: readonly string[], steps: number, canImport = true): Found {
    const definitions = this.#definitions();
    const [head = ""] = names;
    if (SELF.has(head)) return this.#lookup(names.slice(1), steps, false);
    if (this.#types.has(head)) return this.#member(head, names.slice(1), steps);
    const path = names.map(plainName);
    const found = path.flatMap((_name, i) =>
      (definitions.get(path.slice(0, i + 1).join(".")) ?? []).map((value) =>
        value ? this.#at(value.node, [...value.path, ...path.slice(i + 1)], steps - 1) : undefined,
      ),
    );
    if (found.length > 0) return combined(found);
    if (!canImport) return undefined;
    return this.#imported(path);
  }

  #imported(path: readonly string[]): Found {
    const { imports, stars } = this.#names();
    for (let i = path.length; i > 0; i--) {
      const from = imports.get(path.slice(0, i).join("."));
      if (from) return importedKey([from.module], [...from.path, ...path.slice(i)]);
    }
    // Un archivo de Go ve lo que declaran los demás de su carpeta.
    if (this.#family === "go") return importedKey([SAME_PACKAGE], path);
    return stars.length > 0 ? importedKey(stars, path) : undefined;
  }

  /** Si el archivo declara o importa el nombre. */
  #has(path: readonly string[]): boolean {
    const [head = ""] = path;
    if (this.#isDefined(path, 1) || this.#types.has(head)) return true;
    const { imports, stars } = this.#names();
    // En Go, lo importado no se vuelve a exportar.
    return this.#family !== "go" && (imports.has(head) || stars.length > 0);
  }

  #isDefined(path: readonly string[], from: number): boolean {
    const definitions = this.#definitions();
    return path.some(
      (_name, i) => i + 1 >= from && definitions.has(path.slice(0, i + 1).join(".")),
    );
  }

  #names(): ModuleNames {
    this.#module ??= readModule(this.#root, this.#family);
    return this.#module;
  }

  #definitions(): ReadonlyMap<string, readonly (Value | undefined)[]> {
    if (this.#values) return this.#values;
    const values = new Map<string, (Value | undefined)[]>();
    this.#values = values;
    this.#types = new Map(
      this.#root
        .descendantsOfType(DECLARED_TYPES)
        .map((type) => [
          type?.childForFieldName("name")?.text ?? "",
          SETTINGS_CLASS.test(type?.childForFieldName("superclasses")?.text ?? ""),
        ]),
    );
    const add: Add = (name, value, path = []) => {
      const list = values.get(name) ?? [];
      list.push(value && { node: value, path });
      values.set(name, list);
    };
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
      // `this.config.a` es `config.a`.
      const owner = plainName(object.replace(/^(?:this|self|\$this)(?:\.|->)/, ""));
      add(isOwn ? plainName(name.text) : `${owner}.${name.text}`, value);
      return;
    }
    if (target.type === "object_pattern" && value) {
      for (const part of children(target)) {
        const local = part.type === "pair_pattern" ? part.childForFieldName("value") : part;
        const key = part.type === "pair_pattern" ? part.childForFieldName("key") : part;
        if (local && key && NAME_NODES.includes(local.type)) {
          add(local.text, value, [unquote(key.text)]);
        } else {
          for (const name of part.descendantsOfType(NAME_NODES))
            if (name) add(name.text, undefined);
        }
      }
      return;
    }
    // `const { a } = x`, `a, b = …`, `config["a"] = …`: no se sabe qué vale cada nombre.
    for (const name of target.descendantsOfType(NAME_NODES)) {
      if (name) add(plainName(name.text), undefined);
    }
  }
}

type Into = (node: SyntaxNode | null | undefined, path?: readonly string[]) => Found;
type Add = (name: string, value: SyntaxNode | undefined, path?: readonly string[]) => void;

export const lineOf = (node: SyntaxNode): number => node.startPosition.row + 1;

const known = (found: Found): KeySource | undefined => (found === "missing" ? undefined : found);

const importedKey = (modules: readonly string[], path: readonly string[]): ImportedKey => ({
  kind: "imported",
  modules,
  path,
  isFallback: false,
});

function asFallback(key: KeySource | undefined): KeySource | undefined {
  if (key === undefined) return undefined;
  return key.kind === "imported"
    ? { ...key, isFallback: true }
    : { kind: "fallback", node: key.node };
}

/** La clave, si todos los valores están escritos. Con alguno de reserva, es de reserva. */
function combined(found: readonly Found[]): Found {
  if (found.includes(undefined)) return undefined;
  const keys = found.map(known).filter((key) => key !== undefined);
  if (keys.length === 0) return "missing";
  // Con un valor de otro archivo y otro de este, no se sabe cuál es.
  if (keys.length > 1 && keys.some((key) => key.kind === "imported")) return undefined;
  return keys.find((key) => key.kind === "fallback") ?? keys[0];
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

function optionOf(object: SyntaxNode, key: string): SyntaxNode | "missing" | undefined {
  let found: SyntaxNode | "missing" | undefined = "missing";
  for (const child of children(object)) {
    // Lo que venga después puede cambiarla.
    if (SPREADS.has(child.type)) found = undefined;
    if (child.type === "shorthand_property_identifier" && child.text === key) found = child;
    if (child.type !== "pair" && child.type !== "keyed_element") continue;
    const [name, value] = children(child);
    if (name && unquote(name.text) === key) found = value;
  }
  return found;
}

/** `true` si alguna función que contiene el nombre lo recibe como parámetro. */
function isParameter(name: SyntaxNode): boolean {
  for (let node = name.parent; node; node = node.parent) {
    const lists = [
      node.childForFieldName("parameters"),
      node.childForFieldName("parameter"),
      node.childForFieldName("receiver"),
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
