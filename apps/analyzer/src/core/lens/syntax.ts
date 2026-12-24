/**
 * Ayudantes de sintaxis que comparten las lentes de código (ADR-028 L5, ADR-029 S3): resolución
 * de nombres por los imports del archivo y lectura de literales de cadena. Trabajan sobre las
 * capturas de las consultas de cada lente: `@module`, `@local` y `@name` (imports), `@callee` u
 * `@object` + `@property` (llamadas).
 */
import type { Family } from "../code/languages.ts";
import type { Capture, SyntaxNode } from "../code/parser.ts";
import { goModuleBase } from "../tech/catalog.ts";

/** Marca de una parte calculada dentro de un literal (`${id}` en JS, `{id}` en una f-string). */
export const DYNAMIC = "{}";

export interface ImportTracking {
  /** Módulos cuyos imports se siguen; el resto no cambia el nombre de nada. */
  modules: ReadonlySet<string>;
  /** Llamadas que devuelven una instancia que se usa como el propio módulo (`axios.create`). */
  factories?: ReadonlySet<string> | undefined;
}

/**
 * Nombre local → nombre resuelto (`axios`, `httpx.AsyncClient`). `""` marca un nombre importado
 * de un módulo que no se sigue: tapa un global con el mismo nombre (`import fetch from "./x"`).
 */
export function resolveImports(
  matches: readonly Capture[][],
  tracking: ImportTracking,
): Map<string, string> {
  const bindings = new Map<string, string>();
  const instances: Capture[][] = [];
  for (const match of matches) {
    const module = captureText(match, "module");
    if (module === undefined) {
      instances.push(match);
      continue;
    }
    const root = module.split(".")[0] ?? module;
    const tracked = tracking.modules.has(root);
    const name = captureText(match, "name");
    const alias = captureText(match, "local");
    const local = alias ?? name ?? root;
    if (name !== undefined) bindings.set(local, tracked ? `${module}.${name}` : "");
    else bindings.set(local, tracked ? (alias === undefined ? root : module) : "");
  }
  // `const api = axios.create()`: la instancia se usa como el módulo.
  const factories = tracking.factories;
  if (factories === undefined) return bindings;
  for (const match of instances) {
    const local = captureText(match, "local");
    const object = captureText(match, "object");
    const callee = resolveMember(object, captureText(match, "property"), bindings);
    if (local !== undefined && callee !== undefined && factories.has(callee)) {
      bindings.set(local, callee.slice(0, callee.lastIndexOf(".")));
    }
  }
  return bindings;
}

/**
 * Imports de Go (tarea 6A.2, ADR-039): nombre local → ruta del módulo sin versión mayor
 * (`http` → `net/http`, `resty` → `github.com/go-resty/resty`). El nombre local es el alias o el
 * último segmento de la ruta. `""` marca un módulo que no se sigue; `_` y `.` no dan nombre.
 */
export function resolveGoImports(
  matches: readonly Capture[][],
  modules: ReadonlySet<string>,
): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const match of matches) {
    const module = captureText(match, "module");
    if (module === undefined) continue;
    const base = goModuleBase(module);
    const local = captureText(match, "local") ?? base.split("/").at(-1);
    if (local === undefined || local === "_" || local === ".") continue;
    bindings.set(local, modules.has(base) ? base : "");
  }
  return bindings;
}

/**
 * Imports de Java y Kotlin (tarea 6A.6, ADR-046): nombre local → clase (`RestTemplate` →
 * `org.springframework.web.client.RestTemplate`). El nombre local es el alias de Kotlin
 * (`import a.B as C`) o el último segmento; un `import static` lo da al miembro. `""` marca una clase que no se sigue. Un import con `*` no da
 * nombres: no se sabe cuáles trae.
 */
export function resolveJavaImports(
  matches: readonly Capture[][],
  classes: ReadonlySet<string>,
): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const match of matches) {
    const node = captureNode(match, "module");
    // El `*` es un nodo en Java y un token suelto en Kotlin.
    if (node === undefined || node.nextNamedSibling?.type === "asterisk") continue;
    if (node.parent?.text.trimEnd().endsWith("*")) continue;
    const local = captureText(match, "local") ?? node.text.split(".").at(-1);
    if (local !== undefined) bindings.set(local, classes.has(node.text) ? node.text : "");
  }
  return bindings;
}

/** Espacios de nombres que el SDK de .NET importa sin `using` (`ImplicitUsings`). */
const CSHARP_IMPLICIT_USINGS: readonly string[] = ["System", "System.Net.Http"];

/**
 * `using` de C# (tarea 6A.6, ADR-046): nombre local → clase. Un `using` da un espacio de nombres,
 * así que cada clase que se sigue y vive en uno importado (o implícito) queda con su nombre
 * corto. `using Alias = Clase;` da el alias. `""` marca un alias de algo que no se sigue.
 */
export function resolveCSharpImports(
  matches: readonly Capture[][],
  classes: ReadonlySet<string>,
): Map<string, string> {
  const bindings = new Map<string, string>();
  const namespaces = new Set(CSHARP_IMPLICIT_USINGS);
  for (const match of matches) {
    const module = captureText(match, "module");
    if (module === undefined) continue;
    const alias = captureText(match, "local");
    if (alias === undefined) namespaces.add(module);
    else bindings.set(alias, classes.has(module) ? module : "");
  }
  for (const name of classes) {
    const dot = name.lastIndexOf(".");
    const short = name.slice(dot + 1);
    if (dot > 0 && namespaces.has(name.slice(0, dot)) && !bindings.has(short)) {
      bindings.set(short, name);
    }
  }
  return bindings;
}

/**
 * `use` de PHP (tarea 6A.6, ADR-046): nombre local → clase (`Client` → `GuzzleHttp\Client`). El
 * nombre local es el alias o el último segmento. `""` marca una clase que no se sigue.
 */
export function resolvePhpImports(
  matches: readonly Capture[][],
  classes: ReadonlySet<string>,
): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const match of matches) {
    const module = captureText(match, "module")?.replace(/^\\/, "");
    if (module === undefined) continue;
    const local = captureText(match, "local") ?? module.split("\\").at(-1);
    if (local !== undefined) bindings.set(local, classes.has(module) ? module : "");
  }
  return bindings;
}

/** Raíz de una ruta de Rust que se sigue (`reqwest::Client` → `reqwest`), o `undefined`. */
function trackedRustRoot(path: string, modules: ReadonlySet<string>): string | undefined {
  for (const module of modules) {
    if (path === module || path.startsWith(`${module}::`)) return module;
  }
  return undefined;
}

/**
 * `use` de Rust (tarea 6A.6, ADR-046): nombre local → ruta (`env` → `std::env`, `Client` →
 * `reqwest::Client`). Los crates son globales, así que una ruta que empieza por uno que se sigue
 * (`reqwest::get`, en un `use` o en el código: `@crate`) lo deja también ligado a sí mismo.
 */
export function resolveRustImports(
  matches: readonly Capture[][],
  modules: ReadonlySet<string>,
): Map<string, string> {
  const bindings = new Map<string, string>();
  for (const match of matches) {
    const crate = captureText(match, "crate");
    const prefix = captureText(match, "path");
    const name = captureText(match, "name");
    const module =
      captureText(match, "module") ??
      (prefix !== undefined && name !== undefined ? `${prefix}::${name}` : crate);
    if (module === undefined) continue;
    const root = trackedRustRoot(module, modules);
    if (root !== undefined) bindings.set(root, root);
    if (crate !== undefined) continue;
    const local = captureText(match, "local") ?? module.split("::").at(-1);
    if (local !== undefined && local !== "self") bindings.set(local, root ? module : "");
  }
  return bindings;
}

/** Imports del archivo con el resolvedor de su familia. */
export function resolveFileImports(
  family: Family,
  matches: readonly Capture[][],
  tracking: ImportTracking,
): Map<string, string> {
  switch (family) {
    case "go":
      return resolveGoImports(matches, tracking.modules);
    case "java":
    case "kotlin":
      return resolveJavaImports(matches, tracking.modules);
    case "csharp":
      return resolveCSharpImports(matches, tracking.modules);
    case "php":
      return resolvePhpImports(matches, tracking.modules);
    case "rust":
      return resolveRustImports(matches, tracking.modules);
    case "ruby":
      // Las constantes de Ruby son globales (Bundler carga las gemas): se siguen sin import.
      return new Map([...tracking.modules].map((module) => [module, module]));
    case "js":
    case "python":
      return resolveImports(matches, tracking);
  }
}

/**
 * Nombre resuelto de la llamada de una coincidencia: `@callee` (un nombre suelto, que se queda
 * como está si no se importó: así cuentan los globales) o `@object.@property` (solo si el objeto
 * viene de un import que se sigue).
 */
export function resolveCallee(
  match: readonly Capture[],
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  const callee = captureText(match, "callee");
  if (callee !== undefined) {
    const bound = bindings.get(callee);
    if (bound === "") return undefined;
    return bound ?? resolvePath(callee, bindings);
  }
  return resolveMember(captureText(match, "object"), captureText(match, "property"), bindings);
}

/**
 * Ruta de Rust (`env::var`): la primera parte se cambia por lo que dice su `use` (`std::env::var`).
 * Un nombre sin `::`, o cuya primera parte no se importó, se queda como está.
 */
function resolvePath(callee: string, bindings: ReadonlyMap<string, string>): string | undefined {
  const sep = callee.indexOf("::");
  if (sep <= 0) return callee;
  const head = bindings.get(callee.slice(0, sep));
  if (head === "") return undefined;
  return head === undefined ? callee : `${head}${callee.slice(sep)}`;
}

/** `objeto.propiedad`, solo si el objeto viene de un import que se sigue. */
export function resolveMember(
  object: string | undefined,
  property: string | undefined,
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  if (object === undefined || property === undefined) return undefined;
  const bound = bindings.get(object);
  return bound ? `${bound}.${property}` : undefined;
}

export function captureText(match: readonly Capture[], name: string): string | undefined {
  return match.find((c) => c.name === name)?.node.text;
}

export function captureNode(match: readonly Capture[], name: string): SyntaxNode | undefined {
  return match.find((c) => c.name === name)?.node;
}

/** Quita las comillas de una clave de objeto escrita como cadena (`"baseURL"`). */
export function unquote(key: string): string {
  return /^["'].*["']$/.test(key) ? key.slice(1, -1) : key;
}

/**
 * Texto de un literal de cadena: fragmentos tal cual y `{}` en lugar de cada expresión calculada
 * (`${id}` de JS, `{id}` de las f-strings). `undefined` si el nodo no es una cadena.
 */
export function literalText(node: SyntaxNode): string | undefined {
  if (INTERPOLATED_STRINGS.has(node.type)) return interpolatedString(node);
  if (node.type === "string" && node.namedChildren.some((c) => c?.type === "string_start")) {
    return pythonString(node);
  }
  if (FIXED_STRINGS.has(node.type)) return joinedString(node);
  if (node.type !== "string" && node.type !== "template_string") return undefined;
  let out = "";
  for (const child of node.namedChildren) {
    if (!child) continue;
    // `${…}` de JS e `#{…}` de Ruby.
    if (child.type === "template_substitution" || child.type === "interpolation") out += DYNAMIC;
    else out += child.text;
  }
  return out;
}

/** `true` si el nodo es una cadena sin ninguna parte calculada (ni `${…}` ni f-string). */
export function isPlainString(node: SyntaxNode): boolean {
  if (FIXED_STRINGS.has(node.type)) return !node.namedChildren.some(isKotlinTemplate);
  if (INTERPOLATED_STRINGS.has(node.type)) {
    return node.namedChildren.every((c) => c === null || STRING_PARTS.has(c.type));
  }
  if (node.type !== "string" && node.type !== "template_string") return false;
  return !node.namedChildren.some(
    (c) => c?.type === "template_substitution" || c?.type === "interpolation",
  );
}

/**
 * Literales cuyas partes son nodos de contenido. Go: `"…"` y `` `…` ``; Java: `"…"` y los
 * bloques `"""…"""`; C#: `"…"`, `@"…"` y `"""…"""` (las interpoladas `$"…"` son otro nodo); Rust:
 * `"…"` y `r#"…"#`. Solo Kotlin interpola dentro de ellos (`isKotlinTemplate`).
 */
const FIXED_STRINGS: ReadonlySet<string> = new Set([
  "interpreted_string_literal",
  "multiline_string_literal",
  "raw_string_literal",
  "string_literal",
  "verbatim_string_literal",
]);

/**
 * Parte calculada de una cadena de Kotlin: `${…}` es un nodo `interpolation`; `$nombre` llega
 * como un fragmento `$` suelto seguido del nombre.
 */
function isKotlinTemplate(child: SyntaxNode | null): boolean {
  return (
    child?.type === "interpolation" || (child?.type === "string_content" && child.text === "$")
  );
}

/** Cadenas con interpolación que no son las de JS ni Python: PHP `"…$x"` y C# `$"…{x}"`. */
const INTERPOLATED_STRINGS: ReadonlySet<string> = new Set([
  "encapsed_string",
  "interpolated_string_expression",
]);

/** Partes fijas de una cadena interpolada. */
const STRING_PARTS: ReadonlySet<string> = new Set(["string_content", "escape_sequence"]);

/** Texto de una cadena interpolada: partes fijas tal cual y `{}` por cada expresión. */
function interpolatedString(node: SyntaxNode): string {
  let out = "";
  for (const child of node.namedChildren) {
    if (!child || child.type === "interpolation_start") continue;
    out += STRING_PARTS.has(child.type) ? child.text : DYNAMIC;
  }
  return out;
}

/**
 * Texto de un literal: sus fragmentos (con los escapes tal cual), sin las comillas, y `{}` por
 * cada parte calculada de Kotlin.
 */
function joinedString(node: SyntaxNode): string {
  let out = "";
  let dollar = false;
  for (const child of node.namedChildren) {
    // Las comillas de una cadena cruda de C# son nodos (`raw_string_start`, `raw_string_end`).
    if (!child || /_(?:start|end)$/.test(child.type)) continue;
    if (child.type === "interpolation") {
      out += DYNAMIC;
    } else if (dollar) {
      // `$nombre`: el nombre va al principio de este fragmento.
      const name = /^[A-Za-z_]\w*/.exec(child.text)?.[0];
      out += name === undefined ? `$${child.text}` : DYNAMIC + child.text.slice(name.length);
    } else if (!isKotlinTemplate(child)) {
      out += child.text;
    }
    dollar = child.type === "string_content" && child.text === "$";
  }
  return dollar ? `${out}$` : out;
}

function pythonString(node: SyntaxNode): string {
  let out = "";
  for (const child of node.namedChildren) {
    if (!child) continue;
    if (child.type === "string_content") out += child.text;
    else if (child.type === "interpolation") out += DYNAMIC;
  }
  return out;
}

/**
 * Nombre con puntos de una expresión de acceso (`window.localStorage.setItem`), o `undefined` si
 * tiene algo que no es un nombre (una llamada, un índice). Como mucho `MAX_DOTTED_PARTS` partes.
 */
export function dottedName(node: SyntaxNode): string | undefined {
  const parts: string[] = [];
  let current: SyntaxNode | null = node;
  while (current && parts.length < MAX_DOTTED_PARTS) {
    if (current.type === "identifier") {
      parts.unshift(current.text);
      return parts.join(".");
    }
    if (current.type === "member_expression" || current.type === "attribute") {
      const property: SyntaxNode | null =
        current.childForFieldName("property") ?? current.childForFieldName("attribute");
      if (!property) return undefined;
      parts.unshift(property.text);
      current = current.childForFieldName("object");
      continue;
    }
    return undefined;
  }
  return undefined;
}

const MAX_DOTTED_PARTS = 4;
