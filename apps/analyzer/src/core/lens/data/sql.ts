/**
 * Migraciones `.sql` (tarea 6A.4, ADR-042): qué archivos son migraciones, de qué herramienta, y
 * el esquema que dejan (tablas, relaciones y RLS) al aplicarlas en orden.
 *
 * - S1: un `.sql` es migración por su carpeta (`migrations*`, `migrate`, `schema`) o por su nombre
 *   numerado (`0001_x.sql`, Flyway `V1__x.sql`). La herramienta sale de la forma del nombre o de
 *   la marca del texto (goose, dbmate).
 * - S2 y S5: lector propio por sentencias. Antes de leer se borran comentarios y cadenas (también
 *   las de dólar de Postgres), conservando los saltos de línea para las líneas de los hallazgos.
 *   Las expresiones están ancladas y acotadas, y hay topes de sentencias y de longitud. No se
 *   ejecuta nada.
 * - S3: solo cuenta la parte de subida (archivos `up` o la sección Up de goose y dbmate).
 *
 * Todo nombre que sale de aquí pasa por `IDENTIFIER`; el resto se descarta.
 */
import path from "node:path";
import { IDENTIFIER } from "./rules.ts";

export type SqlMigrationTool = "sql-updown" | "flyway" | "goose" | "dbmate" | "sql";
export type SqlMarker = "goose" | "dbmate";

/** Sentencias que se leen como mucho de un archivo. */
export const MAX_SQL_STATEMENTS = 20_000;
/** Caracteres que se miran como mucho de una sentencia. */
const MAX_STATEMENT_CHARS = 64 * 1024;

const MIGRATION_DIR = /^(?:db[_-]?)?(?:migrations?|migrate)(?:[_-][A-Za-z0-9_-]{0,50})?$/i;
const SCHEMA_DIR = /^schemas?$/i;
const NUMBERED = /^\d{1,14}[_-][A-Za-z0-9_.-]{1,200}\.sql$/i;
const FLYWAY = /^(?:[VU]\d{1,14}(?:[._]\d{1,14}){0,5}|R)__[A-Za-z0-9_.-]{1,200}\.sql$/i;
const UP_DOWN = /(?:^|\.)(up|down)\.sql$/i;

/** ¿Es una migración `.sql` por su ruta? (también lo usa la cobertura). */
export function isSqlMigrationPath(relPath: string): boolean {
  if (!relPath.toLowerCase().endsWith(".sql")) return false;
  const name = path.posix.basename(relPath);
  if (NUMBERED.test(name) || FLYWAY.test(name)) return true;
  return path.posix
    .dirname(relPath)
    .split("/")
    .some((d) => MIGRATION_DIR.test(d) || SCHEMA_DIR.test(d));
}

const GOOSE = { up: /^\s*--\s*\+goose\s+up\b/i, down: /^\s*--\s*\+goose\s+down\b/i };
const DBMATE = { up: /^\s*--\s*migrate:up\b/i, down: /^\s*--\s*migrate:down\b/i };

/** Marca de goose o dbmate en el texto. */
export function sqlMarker(text: string): SqlMarker | undefined {
  const lines = text.split("\n");
  if (lines.some((l) => GOOSE.up.test(l))) return "goose";
  if (lines.some((l) => DBMATE.up.test(l))) return "dbmate";
  return undefined;
}

export function sqlTool(relPath: string, marker: SqlMarker | undefined): SqlMigrationTool {
  if (marker !== undefined) return marker;
  const name = path.posix.basename(relPath);
  if (UP_DOWN.test(name)) return "sql-updown";
  if (FLYWAY.test(name)) return "flyway";
  return "sql";
}

/** `down` si es un archivo de bajada (`x.down.sql` o `down.sql`). */
export function sqlDirection(relPath: string): "up" | "down" | undefined {
  const match = UP_DOWN.exec(path.posix.basename(relPath));
  return match?.[1]?.toLowerCase() === "down" ? "down" : match ? "up" : undefined;
}

/** Migración a la que pertenece un archivo `up` o `down` (sin el sufijo, o su carpeta). */
export function migrationBase(relPath: string): string {
  const name = path.posix.basename(relPath);
  if (/^(?:up|down)\.sql$/i.test(name)) return path.posix.dirname(relPath);
  return relPath.replace(/\.(?:up|down)\.sql$/i, "");
}

/** Deja solo la sección Up (goose, dbmate); el resto de líneas, vacías. */
export function upSection(text: string, marker: SqlMarker | undefined): string {
  if (marker === undefined) return text;
  const rules = marker === "goose" ? GOOSE : DBMATE;
  let inUp = false;
  return text
    .split("\n")
    .map((line) => {
      if (rules.up.test(line)) inUp = true;
      else if (rules.down.test(line)) inUp = false;
      else if (inUp) return line;
      return "";
    })
    .join("\n");
}

/**
 * Borra comentarios (`--`, `/* *\/` anidados) y cadenas (`'…'`, `$tag$…$tag$`) con espacios; los
 * saltos de línea y los identificadores entre comillas se conservan.
 */
export function stripSql(text: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    let end: number;
    if (c === "-" && next === "-") {
      end = text.indexOf("\n", i);
      if (end === -1) end = text.length;
      out.push(blank(text.slice(i, end)));
    } else if (c === "/" && next === "*") {
      end = blockCommentEnd(text, i);
      out.push(blank(text.slice(i, end)));
    } else if (c === "'") {
      end = quotedEnd(text, i, "'");
      out.push(blank(text.slice(i, end)));
    } else if (c === '"' || c === "`") {
      end = quotedEnd(text, i, c);
      out.push(text.slice(i, end));
    } else if (c === "$" && !/[A-Za-z0-9_$]/.test(text[i - 1] ?? " ")) {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]{0,62})?\$/.exec(text.slice(i, i + 65))?.[0];
      if (tag === undefined) {
        out.push(c);
        i++;
        continue;
      }
      const close = text.indexOf(tag, i + tag.length);
      end = close === -1 ? text.length : close + tag.length;
      out.push(blank(text.slice(i, end)));
    } else {
      out.push(c ?? "");
      i++;
      continue;
    }
    i = end;
  }
  return out.join("");
}

function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

function blockCommentEnd(text: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    if (text.startsWith("/*", i)) {
      depth++;
      i += 2;
    } else if (text.startsWith("*/", i)) {
      depth--;
      i += 2;
      if (depth === 0) return i;
    } else i++;
  }
  return text.length;
}

/** Fin de `'…'` o `"…"`, con la comilla doblada como escape. */
function quotedEnd(text: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === quote) {
      if (text[i + 1] === quote) i += 2;
      else return i + 1;
    } else i++;
  }
  return text.length;
}

// ---------------------------------------------------------------------------
// Esquema
// ---------------------------------------------------------------------------

export interface SqlTable {
  /** Nombre como se declaró (sin comillas ni esquema). */
  name: string;
  path: string;
  line: number;
  rls: boolean;
}

export interface SqlSchema {
  /** Clave (minúsculas si no iba entre comillas) → tabla. */
  tables: Map<string, SqlTable>;
  /** `origen\0destino` por clave. */
  relations: Set<string>;
}

// Borrar o añadir durante el recorrido de un `Set` es seguro: lo añadido ya no apunta a `from`.

export function emptySchema(): SqlSchema {
  return { tables: new Map(), relations: new Set() };
}

const QID = String.raw`(?:"[^"\n]{1,100}"|\x60[^\x60\n]{1,100}\x60|\[[^\]\n]{1,100}\]|[A-Za-z_][A-Za-z0-9_$]{0,99})`;
const NAME = String.raw`(${QID}(?:\s*\.\s*${QID}){0,2})`;
const CREATE_TABLE = new RegExp(
  String.raw`^create\s+(?:or\s+replace\s+)?(?:(?:global|local)\s+)?(?:(temporary|temp)\s+)?(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?${NAME}`,
  "i",
);
const ALTER_TABLE = new RegExp(
  String.raw`^alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?${NAME}`,
  "i",
);
const RENAME_TO = new RegExp(String.raw`\brename\s+to\s+${NAME}`, "i");
const RENAME_TABLE = new RegExp(String.raw`^rename\s+table\s+${NAME}\s+to\s+${NAME}`, "i");
const DROP_TABLE = /^drop\s+table\s+(?:if\s+exists\s+)?/i;
const ONLY_NAME = new RegExp(String.raw`^${NAME}$`);
const REFERENCES = new RegExp(String.raw`\breferences\s+${NAME}`, "gi");
const ENABLE_RLS = /\b(?:enable|force)\s+row\s+level\s+security\b/i;
const CREATE_POLICY = new RegExp(String.raw`^create\s+policy\s+${QID}\s+on\s+${NAME}`, "i");
const QID_ALL = new RegExp(QID, "g");

/** `public."User"` → `{ key: "User", name: "User" }`; `Users` → `{ key: "users", … }`. */
export function tableName(raw: string): { key: string; name: string } | undefined {
  const last = raw.match(QID_ALL)?.at(-1);
  if (last === undefined) return undefined;
  const quoted = /^["`[]/.test(last);
  const name = quoted ? last.slice(1, -1) : last;
  if (!IDENTIFIER.test(name)) return undefined;
  return { key: quoted ? name : name.toLowerCase(), name };
}

/**
 * Aplica un archivo (ya con solo su parte Up) al esquema. Devuelve `true` si llegó al tope de
 * sentencias.
 */
export function applySql(schema: SqlSchema, text: string, filePath: string): boolean {
  const stripped = stripSql(text);
  let offset = 0;
  let count = 0;
  for (const raw of stripped.split(";")) {
    const start = offset + (raw.length - raw.trimStart().length);
    offset += raw.length + 1;
    const statement = raw.trim().slice(0, MAX_STATEMENT_CHARS);
    if (statement === "") continue;
    if (++count > MAX_SQL_STATEMENTS) return true;
    applyStatement(schema, statement, () => lineAt(stripped, start), filePath);
  }
  return false;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

function applyStatement(
  schema: SqlSchema,
  statement: string,
  line: () => number,
  filePath: string,
): void {
  const create = CREATE_TABLE.exec(statement);
  if (create) {
    const table = create[1] === undefined ? tableName(create[2] ?? "") : undefined;
    if (table === undefined) return;
    if (!schema.tables.has(table.key)) {
      schema.tables.set(table.key, { name: table.name, path: filePath, line: line(), rls: false });
    }
    addReferences(schema, table.key, statement.slice(create[0].length));
    return;
  }
  const alter = ALTER_TABLE.exec(statement);
  if (alter) {
    const table = tableName(alter[1] ?? "");
    if (table === undefined) return;
    const rest = statement.slice(alter[0].length);
    addReferences(schema, table.key, rest);
    if (ENABLE_RLS.test(rest)) markRls(schema, table.key);
    const renamed = RENAME_TO.exec(rest);
    if (renamed) rename(schema, table.key, tableName(renamed[1] ?? ""));
    return;
  }
  const renameTable = RENAME_TABLE.exec(statement);
  if (renameTable) {
    const from = tableName(renameTable[1] ?? "");
    if (from !== undefined) rename(schema, from.key, tableName(renameTable[2] ?? ""));
    return;
  }
  const policy = CREATE_POLICY.exec(statement);
  if (policy) {
    const table = tableName(policy[1] ?? "");
    if (table !== undefined) markRls(schema, table.key);
    return;
  }
  const drop = DROP_TABLE.exec(statement);
  if (drop) {
    const list = statement.slice(drop[0].length).replace(/\s+(?:cascade|restrict)\s*$/i, "");
    for (const part of list.split(",")) {
      const match = ONLY_NAME.exec(part.trim());
      const table = match ? tableName(match[1] ?? "") : undefined;
      if (table !== undefined) remove(schema, table.key);
    }
  }
}

function addReferences(schema: SqlSchema, from: string, text: string): void {
  for (const match of text.matchAll(REFERENCES)) {
    const to = tableName(match[1] ?? "");
    if (to !== undefined && to.key !== from) schema.relations.add(`${from}\0${to.key}`);
  }
}

function markRls(schema: SqlSchema, key: string): void {
  const table = schema.tables.get(key);
  if (table) table.rls = true;
}

function remove(schema: SqlSchema, key: string): void {
  schema.tables.delete(key);
  for (const relation of schema.relations) {
    const [from, to] = relation.split("\0");
    if (from === key || to === key) schema.relations.delete(relation);
  }
}

function rename(
  schema: SqlSchema,
  from: string,
  to: { key: string; name: string } | undefined,
): void {
  const table = schema.tables.get(from);
  if (table === undefined || to === undefined || to.key === from) return;
  schema.tables.delete(from);
  schema.tables.set(to.key, { ...table, name: to.name });
  for (const relation of schema.relations) {
    const [a = "", b = ""] = relation.split("\0");
    if (a !== from && b !== from) continue;
    schema.relations.delete(relation);
    const na = a === from ? to.key : a;
    const nb = b === from ? to.key : b;
    if (na !== nb) schema.relations.add(`${na}\0${nb}`);
  }
}

/** Orden natural de rutas (`V2__` antes que `V10__`), determinista. */
export function naturalCompare(a: string, b: string): number {
  const pa = a.split(/(\d+)/);
  const pb = b.split(/(\d+)/);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    if (x === y) continue;
    if (i % 2 === 1) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    }
    return x < y ? -1 : 1;
  }
  return pa.length - pb.length;
}
