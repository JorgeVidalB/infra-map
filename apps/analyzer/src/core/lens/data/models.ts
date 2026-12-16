/**
 * Extracción de modelos y tablas desde el AST (ADR-031, E7). Neutral respecto al framework: aquí
 * solo se recogen clases, bases, `__tablename__` y llamadas que apuntan a otro modelo; quién es
 * tabla y a qué apunta cada relación lo decide `data.ts` con las dependencias del contenedor.
 *
 * Solo se recorre el nivel superior del archivo y el cuerpo de cada clase, con topes: la entrada
 * es no confiable y el plazo del archivo se comprueba en cada paso.
 */
import type { SyntaxNode } from "../../code/parser.ts";
import { CodeTimeoutError } from "../../code/parser.ts";
import { dottedName, isPlainString, literalText } from "../syntax.ts";
import { DRIZZLE_TABLE_FUNCTIONS, IDENTIFIER } from "./rules.ts";

/** Clases y llamadas que se miran como mucho por archivo y por clase. */
export const MAX_CLASSES_PER_FILE = 500;
export const MAX_CALLS_PER_CLASS = 500;

/** Primer argumento de una llamada de relación: un nombre (`User`, `models.User`) o un texto. */
export type RelationArg = { kind: "name"; value: string } | { kind: "string"; value: string };

/** Llamada dentro de un modelo que puede apuntar a otro (`ForeignKey`, `relationship`, `Field`). */
export interface RawRelation {
  /** Último segmento del nombre de la función (`ForeignKey`, `relationship`). */
  fn: string;
  arg: RelationArg | undefined;
  /** Argumentos con nombre que son texto plano (`to="app.Model"`, `foreign_key="user.id"`). */
  keywords: ReadonlyMap<string, string>;
}

export interface PythonClass {
  name: string;
  line: number;
  /** Bases con puntos (`models.Model`, `Base`). */
  bases: string[];
  /** `table=True` entre las bases (SQLModel). */
  tableKeyword: boolean;
  /** `__tablename__ = "x"` como texto plano y con formato de identificador. */
  tablename: string | undefined;
  /** `class Meta: abstract = True` o `proxy = True` (Django): no es una tabla propia. */
  abstract: boolean;
  relations: RawRelation[];
}

export interface DrizzleTable {
  /** Variable a la que se asigna (`export const users = pgTable(…)`). */
  variable: string;
  /** Primer argumento de `pgTable`. */
  table: string;
  line: number;
  /** Variables a las que apunta con `.references(() => otra.id)`. */
  references: string[];
}

// ---------------------------------------------------------------------------
// Python
// ---------------------------------------------------------------------------

export function pythonClasses(root: SyntaxNode, deadline: number): PythonClass[] {
  const classes: PythonClass[] = [];
  for (const child of root.namedChildren) {
    if (classes.length >= MAX_CLASSES_PER_FILE) break;
    checkDeadline(deadline);
    const node =
      child?.type === "decorated_definition" ? child.childForFieldName("definition") : child;
    if (node?.type !== "class_definition") continue;
    const parsed = pythonClass(node, deadline);
    if (parsed) classes.push(parsed);
  }
  return classes;
}

function pythonClass(node: SyntaxNode, deadline: number): PythonClass | undefined {
  const name = node.childForFieldName("name")?.text;
  if (name === undefined || !IDENTIFIER.test(name)) return undefined;
  const result: PythonClass = {
    name,
    line: node.startPosition.row + 1,
    bases: [],
    tableKeyword: false,
    tablename: undefined,
    abstract: false,
    relations: [],
  };
  for (const base of node.childForFieldName("superclasses")?.namedChildren ?? []) {
    if (!base) continue;
    if (base.type === "keyword_argument") {
      const key = base.childForFieldName("name")?.text;
      if (key === "table" && base.childForFieldName("value")?.type === "true") {
        result.tableKeyword = true;
      }
      continue;
    }
    const dotted = dottedName(base);
    if (dotted !== undefined) result.bases.push(dotted);
  }
  const body = node.childForFieldName("body");
  let calls = 0;
  for (const statement of body?.namedChildren ?? []) {
    checkDeadline(deadline);
    if (!statement) continue;
    if (statement.type === "class_definition") {
      if (statement.childForFieldName("name")?.text === "Meta" && isAbstractMeta(statement)) {
        result.abstract = true;
      }
      continue;
    }
    const assignment =
      statement.type === "expression_statement" ? statement.namedChildren[0] : null;
    if (assignment?.type !== "assignment") continue;
    const left = assignment.childForFieldName("left");
    const right = assignment.childForFieldName("right");
    if (!left || !right) continue;
    if (left.text === "__tablename__") {
      const text = isPlainString(right) ? literalText(right) : undefined;
      if (text !== undefined && IDENTIFIER.test(text)) result.tablename = text;
      continue;
    }
    for (const call of [right, ...right.descendantsOfType("call")]) {
      if (call?.type !== "call") continue;
      if (++calls > MAX_CALLS_PER_CLASS) break;
      const relation = pythonRelation(call);
      if (relation) result.relations.push(relation);
    }
  }
  return result;
}

/** `class Meta:` con `abstract = True` o `proxy = True`. */
function isAbstractMeta(meta: SyntaxNode): boolean {
  for (const statement of meta.childForFieldName("body")?.namedChildren ?? []) {
    const assignment =
      statement?.type === "expression_statement" ? statement.namedChildren[0] : null;
    if (assignment?.type !== "assignment") continue;
    const key = assignment.childForFieldName("left")?.text;
    const value = assignment.childForFieldName("right")?.type;
    if ((key === "abstract" || key === "proxy") && value === "true") return true;
  }
  return false;
}

function pythonRelation(call: SyntaxNode): RawRelation | undefined {
  const fn = dottedName(call.childForFieldName("function") ?? call)
    ?.split(".")
    .at(-1);
  if (fn === undefined) return undefined;
  const args = call.childForFieldName("arguments");
  let arg: RelationArg | undefined;
  const keywords = new Map<string, string>();
  for (const child of args?.namedChildren ?? []) {
    if (!child || child.type === "comment") continue;
    if (child.type === "keyword_argument") {
      const key = child.childForFieldName("name")?.text;
      const value = child.childForFieldName("value");
      const text = value && isPlainString(value) ? literalText(value) : undefined;
      if (key !== undefined && text !== undefined) keywords.set(key, text);
      continue;
    }
    arg ??= relationArg(child);
  }
  return { fn, arg, keywords };
}

function relationArg(node: SyntaxNode): RelationArg | undefined {
  if (isPlainString(node)) {
    const text = literalText(node);
    return text === undefined ? undefined : { kind: "string", value: text };
  }
  const dotted = dottedName(node);
  return dotted === undefined ? undefined : { kind: "name", value: dotted };
}

// ---------------------------------------------------------------------------
// TypeScript y JavaScript (Drizzle)
// ---------------------------------------------------------------------------

export function drizzleTables(root: SyntaxNode, deadline: number): DrizzleTable[] {
  const tables: DrizzleTable[] = [];
  for (const child of root.namedChildren) {
    if (tables.length >= MAX_CLASSES_PER_FILE) break;
    checkDeadline(deadline);
    const declaration =
      child?.type === "export_statement" ? child.childForFieldName("declaration") : child;
    if (declaration?.type !== "lexical_declaration") continue;
    for (const declarator of declaration.namedChildren) {
      if (declarator?.type !== "variable_declarator") continue;
      const table = drizzleTable(declarator);
      if (table) tables.push(table);
    }
  }
  return tables;
}

function drizzleTable(declarator: SyntaxNode): DrizzleTable | undefined {
  const variable = declarator.childForFieldName("name");
  const value = declarator.childForFieldName("value");
  if (variable?.type !== "identifier" || value?.type !== "call_expression") return undefined;
  const fn = value.childForFieldName("function");
  if (fn?.type !== "identifier" || !DRIZZLE_TABLE_FUNCTIONS.has(fn.text)) return undefined;
  const first = value.childForFieldName("arguments")?.namedChildren[0];
  const table = first && isPlainString(first) ? literalText(first) : undefined;
  if (table === undefined || !IDENTIFIER.test(table) || !IDENTIFIER.test(variable.text)) {
    return undefined;
  }
  const references: string[] = [];
  let calls = 0;
  for (const call of value.descendantsOfType("call_expression")) {
    if (!call || ++calls > MAX_CALLS_PER_CLASS) break;
    const target = referenceTarget(call);
    if (target !== undefined) references.push(target);
  }
  return { variable: variable.text, table, line: declarator.startPosition.row + 1, references };
}

/** `.references(() => users.id)` → `users`. */
function referenceTarget(call: SyntaxNode): string | undefined {
  const fn = call.childForFieldName("function");
  if (fn?.type !== "member_expression") return undefined;
  if (fn.childForFieldName("property")?.text !== "references") return undefined;
  const arrow = call.childForFieldName("arguments")?.namedChildren[0];
  if (arrow?.type !== "arrow_function") return undefined;
  const body = arrow.childForFieldName("body");
  if (body?.type !== "member_expression") return undefined;
  const object = body.childForFieldName("object");
  return object?.type === "identifier" && IDENTIFIER.test(object.text) ? object.text : undefined;
}

function checkDeadline(deadline: number): void {
  if (performance.now() > deadline) throw new CodeTimeoutError("modelos: tiempo agotado");
}
