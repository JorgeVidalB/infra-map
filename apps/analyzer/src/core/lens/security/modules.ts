/**
 * Qué importa y qué exporta un archivo de JavaScript, TypeScript, Python o Go, para seguir una clave
 * hasta el archivo donde está escrita (ADR-067). Solo nombres y módulos: nunca valores.
 */
import path from "node:path";
import type { Family } from "../../code/languages.ts";
import type { SyntaxNode } from "../../code/parser.ts";
import type { RepoReader } from "../../repo/reader.ts";
import { literalText } from "../syntax.ts";

/** El propio paquete de Go: los demás archivos de la carpeta. */
export const SAME_PACKAGE = "";

export interface ImportedName {
  module: string;
  /** Qué se toma del módulo: `[]` es entero, `["default"]` o `["secret"]`. */
  path: readonly string[];
}

export interface ModuleNames {
  imports: ReadonlyMap<string, ImportedName>;
  /** Módulos de los que se importa todo: `from .base import *`. */
  stars: readonly string[];
  /** Lo exportado con otro nombre o desde otro módulo. */
  exports: ReadonlyMap<string, { module: string | undefined; path: readonly string[] }>;
  defaultExport: SyntaxNode | undefined;
  /** `export * from "./x"`. */
  exportStars: readonly string[];
}

export const children = (node: SyntaxNode): SyntaxNode[] =>
  node.namedChildren.filter(
    (child) => child !== null && !child.type.includes("comment"),
  ) as SyntaxNode[];

export function readModule(root: SyntaxNode, family: Family): ModuleNames {
  const imports = new Map<string, ImportedName>();
  const stars: string[] = [];
  const empty = { exports: new Map(), defaultExport: undefined, exportStars: [] };
  if (family === "js") return { imports: jsImports(root), stars, ...jsExports(root) };
  if (family === "go") {
    for (const spec of nodes(root, "import_spec")) {
      const module = literalOf(spec.childForFieldName("path"));
      const local = spec.childForFieldName("name")?.text ?? module.split("/").at(-1) ?? "";
      imports.set(local, { module, path: [] });
    }
  }
  if (family === "python") {
    for (const statement of nodes(root, "import_statement")) {
      for (const item of children(statement)) {
        const module = item.childForFieldName("name")?.text ?? item.text;
        imports.set(item.childForFieldName("alias")?.text ?? module, { module, path: [] });
      }
    }
    for (const statement of nodes(root, "import_from_statement")) {
      const [from, ...items] = children(statement);
      if (!from) continue;
      for (const item of items) {
        if (item.type === "wildcard_import") stars.push(from.text);
        const name = item.childForFieldName("name")?.text ?? item.text;
        const local = item.childForFieldName("alias")?.text ?? name;
        imports.set(local, { module: from.text, path: [name] });
      }
    }
  }
  return { imports, stars, ...empty };
}

function jsImports(root: SyntaxNode): Map<string, ImportedName> {
  const imports = new Map<string, ImportedName>();
  for (const statement of nodes(root, "import_statement")) {
    const module = literalOf(statement.childForFieldName("source"));
    const clause = children(statement).find((child) => child.type === "import_clause");
    if (!clause) continue;
    for (const item of children(clause)) {
      if (item.type === "identifier") imports.set(item.text, { module, path: ["default"] });
      const [namespace] = children(item);
      if (item.type === "namespace_import" && namespace) {
        imports.set(namespace.text, { module, path: [] });
      }
    }
    for (const { name, alias } of nodes(clause, "import_specifier").map(namesOf)) {
      imports.set(alias, { module, path: [name] });
    }
  }
  return imports;
}

function jsExports(
  root: SyntaxNode,
): Pick<ModuleNames, "exports" | "defaultExport" | "exportStars"> {
  const exports = new Map<string, { module: string | undefined; path: readonly string[] }>();
  const exportStars: string[] = [];
  let defaultExport: SyntaxNode | undefined;
  for (const statement of children(root).filter((child) => child.type === "export_statement")) {
    const source = statement.childForFieldName("source");
    const module = source ? literalOf(source) : undefined;
    defaultExport ??= statement.childForFieldName("value") ?? undefined;
    const specifiers = nodes(statement, "export_specifier").map(namesOf);
    for (const { name, alias } of specifiers) exports.set(alias, { module, path: [name] });
    const isStar = statement.children.some((child) => child?.type === "*");
    if (module !== undefined && isStar) exportStars.push(module);
  }
  return { exports, defaultExport, exportStars };
}

const nodes = (root: SyntaxNode, type: string): SyntaxNode[] =>
  root.descendantsOfType(type).filter((node) => node !== null);

const literalOf = (node: SyntaxNode | null): string => (node && literalText(node)) ?? "";

function namesOf(specifier: SyntaxNode): { name: string; alias: string } {
  const name = specifier.childForFieldName("name")?.text ?? "";
  return { name, alias: specifier.childForFieldName("alias")?.text ?? name };
}

// ---------------------------------------------------------------------------
// De un módulo a sus archivos
// ---------------------------------------------------------------------------

const JS_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".json"];

/** Archivos de Go de un paquete que se leen como mucho; con más, no se sigue la clave. */
const MAX_PACKAGE_FILES = 100;

export interface ModuleFiles {
  files: readonly string[];
  /** Lo que queda por leer dentro de esos archivos. */
  path: readonly string[];
}

/** Archivos del repo que son el módulo, visto desde la carpeta `dir`. Vacío si no está en el repo. */
export async function moduleFiles(
  repo: RepoReader,
  family: Family,
  dir: string,
  { module, path: names }: ImportedName,
): Promise<ModuleFiles> {
  const none = { files: [], path: names };
  if (family === "js") {
    const file = jsFile(repo, dir, module);
    return file === undefined ? none : { files: [file], path: names };
  }
  if (family === "python") {
    const [name, ...rest] = names;
    // `from app import config`: `config` puede ser otro archivo.
    const inner =
      name && pythonFile(repo, dir, `${module}${module.endsWith(".") ? "" : "."}${name}`);
    if (inner) return { files: [inner], path: rest };
    const file = pythonFile(repo, dir, module);
    return file === undefined ? none : { files: [file], path: names };
  }
  if (family !== "go") return none;
  const folder = module === SAME_PACKAGE ? dir : await goFolder(repo, module);
  if (folder === undefined) return none;
  const files = repo
    .listDir(folder)
    .map((file) => file.path)
    .filter((file) => file.endsWith(".go") && !file.endsWith("_test.go"));
  return { files: files.length > MAX_PACKAGE_FILES ? [] : files, path: names };
}

function jsFile(repo: RepoReader, dir: string, module: string): string | undefined {
  const alias = /^(?:@|~)\/(.+)$/.exec(module)?.[1];
  let bases: string[];
  if (/^\.\.?(?:\/|$)/.test(module)) bases = [join(dir, module)];
  // `@/config`: los nombres cortos habituales, desde la carpeta más cercana.
  else if (alias !== undefined) {
    bases = parents(dir).flatMap((parent) => [join(parent, "src", alias), join(parent, alias)]);
  } else if (module.startsWith("src/")) bases = parents(dir).map((parent) => join(parent, module));
  else return undefined;
  for (const base of bases) {
    const bare = base.replace(/\.[cm]?jsx?$/, "");
    const files = [
      ...(path.posix.extname(base) === "" ? [] : [base]),
      ...JS_EXTENSIONS.map((extension) => `${bare}${extension}`),
      ...JS_EXTENSIONS.map((extension) => join(base, `index${extension}`)),
    ];
    const file = files.find((name) => repo.has(name));
    if (file !== undefined) return file;
  }
  return undefined;
}

function pythonFile(repo: RepoReader, dir: string, module: string): string | undefined {
  const dots = /^\.*/.exec(module)?.[0].length ?? 0;
  const inner = module.slice(dots).replaceAll(".", "/");
  const bases =
    dots > 0
      ? [join(dir, ...Array.from({ length: dots - 1 }, () => ".."), inner)]
      : parents(dir).map((parent) => join(parent, inner));
  return bases
    .flatMap((base) => [`${base}.py`, join(base, "__init__.py")])
    .find((file) => repo.has(file));
}

/** Carpeta de un paquete de Go del propio repo, según el `module` de cada `go.mod`. */
async function goFolder(repo: RepoReader, module: string): Promise<string | undefined> {
  for (const manifest of repo.filesNamed("go.mod")) {
    // oxlint-disable-next-line no-await-in-loop -- casi siempre hay uno
    const read = await repo.readText(manifest.path);
    const name = read.ok ? /^module[ \t]+"?([^\s"]+)/m.exec(read.text)?.[1] : undefined;
    if (name === undefined) continue;
    if (module === name) return manifest.dir;
    if (module.startsWith(`${name}/`)) return join(manifest.dir, module.slice(name.length + 1));
  }
  return undefined;
}

/** Ruta del repo; la raíz es `""`, y lo que sale de él empieza por `..` y no existe. */
function join(...parts: string[]): string {
  const joined = path.posix.join(...parts);
  return joined === "." ? "" : joined.replace(/\/$/, "");
}

/** La carpeta y las que la contienen, de dentro afuera. */
function parents(dir: string): string[] {
  const parts = dir === "" ? [] : dir.split("/");
  return [...parts.map((_part, i) => parts.slice(0, parts.length - i).join("/")), ""];
}
