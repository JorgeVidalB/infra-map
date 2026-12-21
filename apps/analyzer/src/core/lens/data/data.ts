/**
 * Lente de datos (tarea 5.5, ADR-031, E6 y E7): ORM, migraciones, tablas y relaciones.
 *
 * - **ORM** (E6): de las dependencias que publican los detectores (`ORM_LIBRARIES`).
 * - **Migraciones** (E6): se cuentan por la ruta (Django, Alembic, Prisma y Drizzle). Si están
 *   aplicadas no se sabe desde el repo (fase 7). Aviso por `RunSQL` en una migración de Django.
 * - **Tablas** (E7): con el AST, según las dependencias del contenedor:
 *   - modelos de Django: en `models.py` o `models/`, y que heredan de `models.Model`, de otro
 *     modelo o de una base conocida de una librería (`DJANGO_MODEL_BASES`);
 *   - clases de SQLAlchemy y SQLModel, y `pgTable` de Drizzle.
 *
 *   Nodo `table` dentro del contenedor y arista `fk` si la relación apunta a un modelo del mismo
 *   contenedor sin ambigüedad. Prisma (`schema.prisma`) solo se cuenta.
 * - Aviso por una app de Django con modelos y sin carpeta `migrations/`.
 * - **Migraciones `.sql`** (6A.4, ADR-042): se cuentan por herramienta y, en un contenedor sin
 *   tablas de un ORM, su parte Up aplicada en orden da tablas (`sql`), relaciones y RLS (`sql.ts`).
 *
 * Solo se parsean los archivos que pueden declarar modelos (`shouldParse`). Los nombres que llegan
 * al grafo pasan por `IDENTIFIER`; los mensajes son fijos, con etiquetas propias y números.
 */
import path from "node:path";
import type { Edge, Finding, Severity } from "@infra-map/graph-schema";
import { TEST_DIRS } from "../../code/files.ts";
import { family as languageFamily } from "../../code/languages.ts";
import { containers, ownerOf, scanCode, type CodeFile, type Container } from "../../code/scan.ts";
import type { NodeDependencies, NodeDraft } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { makeId, ROOT_ID } from "../../ids.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { compare, type RepoFile, type RepoReader } from "../../repo/reader.ts";
import { tableKey } from "../../tech/catalog.ts";
import type { Lens, LensResult } from "../types.ts";
import type { SyntaxNode } from "../../code/parser.ts";
import {
  drizzleTables,
  pythonClasses,
  type DrizzleTable,
  type PythonClass,
  type RawRelation,
} from "./models.ts";
import {
  DJANGO_MIGRATION,
  DJANGO_MODEL_BASES,
  DJANGO_RELATION_FIELDS,
  FAMILY_DEPENDENCIES,
  FAMILY_LABELS,
  IDENTIFIER,
  MAX_RELATIONS,
  MAX_TABLES_PER_NODE,
  MIGRATION_LABELS,
  ORM_LIBRARIES,
  PRISMA_MIGRATION,
  PRISMA_MODEL,
  type MigrationTool,
  type ModelFamily,
} from "./rules.ts";
import {
  applySql,
  emptySchema,
  isSqlMigrationPath,
  migrationBase,
  naturalCompare,
  sqlDirection,
  sqlMarker,
  sqlTool,
  upSection,
  type SqlMarker,
  type SqlSchema,
} from "./sql.ts";

export const DATA_LENS_ID = "data";

export interface DataLensOptions {
  limits?: Partial<CodeLimits>;
}

interface Hit {
  owner: string;
  ruleId: string;
  severity: Severity;
  message: string;
  path?: string | undefined;
  line?: number | undefined;
}

/** Clase de Python con su archivo y su contenedor. */
interface PyEntry extends PythonClass {
  owner: string;
  path: string;
  /** Carpeta de la app de Django (`shop/orders` para `shop/orders/models.py` o `models/x.py`). */
  appDir: string;
}

interface DrizzleEntry extends DrizzleTable {
  owner: string;
  path: string;
}

/** Tabla ya resuelta, antes de convertirla en nodo. */
interface Table {
  id: string;
  name: string;
  owner: string;
  family: ModelFamily;
  path: string;
  line: number;
  /** Solo SQL: la tabla tiene RLS. */
  rls?: boolean | undefined;
}

/** Migración `.sql` leída, con solo su parte Up. */
interface SqlFile {
  owner: string;
  path: string;
  text: string;
}

export function createDataLens(options: DataLensOptions = {}): Lens {
  const limits: CodeLimits = { ...DEFAULT_CODE_LIMITS, ...options.limits };
  return {
    id: DATA_LENS_ID,
    priority: 1,
    async analyze(ctx) {
      const families = familiesByNode(ctx.dependencies);
      const system =
        ctx.nodes.find((n) => n.kind === "system" && n.parentId === undefined)?.id ?? ROOT_ID;
      const hits: Hit[] = orms(ctx.dependencies);
      const python: PyEntry[] = [];
      const drizzle: DrizzleEntry[] = [];
      const sqlFiles: SqlFile[] = [];
      const markers = new Map<string, SqlMarker>();
      const stopped = await scanCode(
        {
          ...ctx,
          limits,
          text: {
            include: (file) => file.name === "schema.prisma" || isSqlFile(file),
            fallbackOwner: system,
            visit: ({ file, owner, text }) => {
              if (!isSqlFile(file)) {
                hits.push(...textHits(file, owner, text));
                return;
              }
              const marker = sqlMarker(text);
              if (marker !== undefined) markers.set(file.path, marker);
              if (owner === system || sqlDirection(file.path) === "down") return;
              sqlFiles.push({ owner, path: file.path, text: upSection(text, marker) });
            },
          },
          shouldParse: (file, text) => mayDeclareModels(file, text),
        },
        (file, root) => collect(file, root, families, python, drizzle),
      );
      hits.push(...migrations(ctx.repo, containers(ctx.nodes, ctx.source), system, markers));
      const sql = sqlSchemas(sqlFiles, ctx.diagnostics);
      const tables = resolveTables(python, drizzle, families, sql.schemas);
      hits.push(...djangoWithoutMigrations(python, families, ctx.repo));
      const result = toResult(groupRunSql(hits), tables, ctx.source, limits, ctx.diagnostics);
      return { ...result, truncated: stopped || sql.truncated || result.truncated === true };
    },
  };
}

export const dataLens: Lens = createDataLens();

// ---------------------------------------------------------------------------
// ORM (E6)
// ---------------------------------------------------------------------------

function orms(dependencies: readonly NodeDependencies[]): Hit[] {
  const byNode = new Map<string, Set<string>>();
  for (const { nodeId, ecosystem, names } of dependencies) {
    const found = byNode.get(nodeId) ?? new Set<string>();
    for (const name of names) {
      const label = ORM_LIBRARIES[ecosystem].get(tableKey(ecosystem, name));
      if (label !== undefined) found.add(label);
    }
    byNode.set(nodeId, found);
  }
  const hits: Hit[] = [];
  for (const [owner, labels] of byNode) {
    for (const label of [...labels].toSorted(compare)) {
      hits.push({ owner, ruleId: "data/orm", severity: "ok", message: `ORM: ${label}` });
    }
  }
  return hits;
}

/** Familias de modelos activas en cada contenedor, por sus dependencias. */
function familiesByNode(
  dependencies: readonly NodeDependencies[],
): ReadonlyMap<string, ReadonlySet<ModelFamily>> {
  const byNode = new Map<string, Set<ModelFamily>>();
  for (const { nodeId, ecosystem, names } of dependencies) {
    const set = byNode.get(nodeId) ?? new Set<ModelFamily>();
    const normalized = new Set(names.map((n) => tableKey(ecosystem, n)));
    for (const [family, deps] of Object.entries(FAMILY_DEPENDENCIES)) {
      if (deps.some((d) => normalized.has(d))) set.add(family as ModelFamily);
    }
    byNode.set(nodeId, set);
  }
  return byNode;
}

// ---------------------------------------------------------------------------
// Recogida (AST y texto)
// ---------------------------------------------------------------------------

/** Solo se parsea lo que puede declarar modelos; las migraciones nunca. */
export function mayDeclareModels(file: RepoFile, text: string): boolean {
  if (DJANGO_MIGRATION.test(file.path)) return false;
  if (file.name.endsWith(".py")) {
    return text.includes("class ") && (text.includes("Model") || text.includes("__tablename__"));
  }
  if (file.name.endsWith(".go")) return false;
  return text.includes("drizzle-orm") && text.includes("Table(");
}

function collect(
  file: CodeFile,
  root: SyntaxNode,
  families: ReadonlyMap<string, ReadonlySet<ModelFamily>>,
  python: PyEntry[],
  drizzle: DrizzleEntry[],
): void {
  const active = families.get(file.owner);
  if (!active) return;
  const filePath = file.file.path;
  if (file.language === "python") {
    if (!active.has("django") && !active.has("sqlalchemy")) return;
    const appDir = djangoAppDir(filePath);
    for (const cls of pythonClasses(root, file.deadline)) {
      python.push({ ...cls, owner: file.owner, path: filePath, appDir });
    }
    return;
  }
  // Drizzle es de JS. Los modelos de Go (GORM, ent; ADR-039, G6) y de Java (JPA; ADR-046) aún no
  // se leen.
  if (languageFamily(file.language) !== "js" || !active.has("drizzle")) return;
  for (const table of drizzleTables(root, file.deadline)) {
    drizzle.push({ ...table, owner: file.owner, path: filePath });
  }
}

/** `a/b/models.py` y `a/b/models/x.py` → `a/b`; otro archivo → su carpeta. */
function djangoAppDir(filePath: string): string {
  const dir = path.posix.dirname(filePath);
  const app = path.posix.basename(dir) === "models" ? path.posix.dirname(dir) : dir;
  return app === "." ? "" : app;
}

/** Modelos de `schema.prisma` y migraciones de Django con `RunSQL` (una marca por archivo). */
function textHits(file: RepoFile, owner: string, text: string): Hit[] {
  if (file.name === "schema.prisma") {
    const models = text.split("\n").filter((line) => PRISMA_MODEL.test(line)).length;
    if (models === 0) return [];
    const message = `Prisma: ${plural(models, "modelo", "modelos")} en schema.prisma`;
    return [{ owner, ruleId: "data/prisma-schema", severity: "ok", message, path: file.path }];
  }
  if (!DJANGO_MIGRATION.test(file.path)) return [];
  const line = runSqlLine(text);
  if (line === undefined) return [];
  return [{ owner, ruleId: RUNSQL_RULE, severity: "warn", message: "", path: file.path, line }];
}

const RUNSQL_RULE = "data/django-runsql";

/** Primera línea con `RunSQL(`, o `undefined`. La usa también el script de fixtures. */
export function runSqlLine(text: string): number | undefined {
  if (!text.includes("RunSQL(")) return undefined;
  const index = text.split("\n").findIndex((content) => content.includes("RunSQL("));
  return index === -1 ? undefined : index + 1;
}

/**
 * Un solo aviso de `RunSQL` por contenedor, con el número de migraciones y la ubicación de la
 * primera: en un repo grande (saleor tiene 179) un aviso por archivo taparía el resto del panel.
 */
function groupRunSql(hits: readonly Hit[]): Hit[] {
  const marks = groupBy(
    hits.filter((h) => h.ruleId === RUNSQL_RULE),
    (h) => h.owner,
  );
  const grouped: Hit[] = [];
  for (const [owner, list] of [...marks].toSorted(([a], [b]) => compare(a, b))) {
    const first = list.toSorted((a, b) => compare(a.path ?? "", b.path ?? ""))[0];
    const count = plural(list.length, "migración", "migraciones");
    grouped.push({
      owner,
      ruleId: RUNSQL_RULE,
      severity: "warn",
      message: `${count} con SQL a mano (RunSQL): revise que sean reversibles y portables`,
      path: first?.path,
      line: first?.line,
    });
  }
  return [...hits.filter((h) => h.ruleId !== RUNSQL_RULE), ...grouped];
}

// ---------------------------------------------------------------------------
// Migraciones (E6)
// ---------------------------------------------------------------------------

/** Carpetas que no cuentan: ocultas, de pruebas y de ejemplos. */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([...TEST_DIRS, "example", "examples"]);

interface MigrationCount {
  files: number;
  apps: Set<string>;
  /** Migraciones distintas (un par `up`/`down` es una). */
  bases: Set<string>;
  down: number;
}

function migrations(
  repo: RepoReader,
  owners: readonly Container[],
  system: string,
  markers: ReadonlyMap<string, SqlMarker>,
): Hit[] {
  const counts = new Map<string, Map<MigrationTool, MigrationCount>>();
  for (const file of repo.files()) {
    const dirs = file.dir === "" ? [] : file.dir.split("/");
    if (dirs.some((d) => d.startsWith(".") || SKIPPED_DIRS.has(d))) continue;
    const tool = migrationTool(file, repo, markers);
    if (tool === undefined) continue;
    const owner = ownerOf(file.path, owners) ?? system;
    const byTool = counts.get(owner) ?? new Map();
    counts.set(owner, byTool);
    const entry = byTool.get(tool) ?? { files: 0, apps: new Set(), bases: new Set(), down: 0 };
    byTool.set(tool, entry);
    entry.files++;
    entry.apps.add(file.dir);
    entry.bases.add(migrationBase(file.path));
    if (sqlDirection(file.path) === "down") entry.down++;
  }
  const hits: Hit[] = [];
  for (const [owner, byTool] of [...counts].toSorted(([a], [b]) => compare(a, b))) {
    for (const [tool, count] of [...byTool].toSorted(([a], [b]) => compare(a, b))) {
      const where = tool === "django" ? ` en ${plural(count.apps.size, "app", "apps")}` : "";
      const total = tool === "sql-updown" ? count.bases.size : count.files;
      const down = count.down > 0 ? ", con reversión" : "";
      hits.push({
        owner,
        ruleId: `data/migrations-${tool}`,
        severity: "ok",
        message: `Migraciones de ${MIGRATION_LABELS[tool]}: ${total}${where}${down}`,
      });
    }
  }
  return hits;
}

function migrationTool(
  file: RepoFile,
  repo: RepoReader,
  markers: ReadonlyMap<string, SqlMarker>,
): MigrationTool | undefined {
  if (DJANGO_MIGRATION.test(file.path)) return "django";
  if (PRISMA_MIGRATION.test(file.path)) return "prisma";
  // Alembic: `<carpeta>/versions/x.py` con `<carpeta>/env.py`.
  if (file.name.endsWith(".py") && path.posix.basename(file.dir) === "versions") {
    const parent = path.posix.dirname(file.dir);
    if (repo.has(parent === "." ? "env.py" : `${parent}/env.py`)) return "alembic";
  }
  // Drizzle: `.sql` junto a `meta/_journal.json`.
  if (
    file.name.endsWith(".sql") &&
    repo.has(`${file.dir === "" ? "" : `${file.dir}/`}meta/_journal.json`)
  ) {
    return "drizzle";
  }
  if (isSqlMigrationPath(file.path)) return sqlTool(file.path, markers.get(file.path));
  return undefined;
}

/** Migración `.sql` fuera de carpetas de pruebas, de ejemplos u ocultas. */
function isSqlFile(file: RepoFile): boolean {
  const dirs = file.dir === "" ? [] : file.dir.split("/");
  return (
    isSqlMigrationPath(file.path) && !dirs.some((d) => d.startsWith(".") || SKIPPED_DIRS.has(d))
  );
}

/** Esquema de cada contenedor: sus migraciones Up aplicadas en orden natural de ruta. */
function sqlSchemas(
  files: readonly SqlFile[],
  diagnostics: Pick<Diagnostics, "warn">,
): { schemas: Map<string, SqlSchema>; truncated: boolean } {
  const schemas = new Map<string, SqlSchema>();
  let truncated = false;
  for (const file of files.toSorted((a, b) => naturalCompare(a.path, b.path))) {
    const schema = schemas.get(file.owner) ?? emptySchema();
    schemas.set(file.owner, schema);
    if (applySql(schema, file.text, file.path)) {
      diagnostics.warn("code-limit", `${file.path}: demasiadas sentencias SQL`);
      truncated = true;
    }
  }
  return { schemas, truncated };
}

// ---------------------------------------------------------------------------
// Tablas y relaciones (E7)
// ---------------------------------------------------------------------------

interface Resolved {
  tables: Table[];
  relations: { from: string; to: string }[];
}

function resolveTables(
  python: readonly PyEntry[],
  drizzle: readonly DrizzleEntry[],
  families: ReadonlyMap<string, ReadonlySet<ModelFamily>>,
  sql: ReadonlyMap<string, SqlSchema>,
): Resolved {
  const out: Resolved = { tables: [], relations: [] };
  const byOwner = groupBy(python, (c) => c.owner);
  for (const [owner, classes] of byOwner) {
    const active = families.get(owner);
    if (active?.has("django")) django(classes, out);
    else if (active?.has("sqlalchemy")) sqlalchemy(classes, owner, out);
  }
  for (const [owner, tables] of groupBy(drizzle, (t) => t.owner)) drizzleOwner(tables, owner, out);
  // S4: el SQL solo da tablas a un contenedor que no las tiene ya de un ORM.
  const withTables = new Set(out.tables.map((t) => t.owner));
  for (const [owner, schema] of sql) if (!withTables.has(owner)) sqlOwner(schema, owner, out);
  return out;
}

function sqlOwner(schema: SqlSchema, owner: string, out: Resolved): void {
  const ids = new Map<string, string>();
  for (const [key, table] of schema.tables) {
    const id = makeId("table", owner, key);
    ids.set(key, id);
    out.tables.push({ id, owner, family: "sql", ...table });
  }
  for (const relation of schema.relations) {
    const [from = "", to = ""] = relation.split("\0");
    const a = ids.get(from);
    const b = ids.get(to);
    if (a !== undefined && b !== undefined && a !== b) out.relations.push({ from: a, to: b });
  }
}

/** Modelos de Django: heredan de `models.Model` o de otro modelo del contenedor. */
function djangoModels(all: readonly PyEntry[]): PyEntry[] {
  const classes = all.filter((c) => isDjangoModelsModule(c.path));
  const models = new Set<string>();
  let changed = true;
  // Punto fijo acotado: cada vuelta añade al menos un nombre nuevo.
  for (let round = 0; changed && round <= classes.length; round++) {
    changed = false;
    for (const cls of classes) {
      if (models.has(cls.name)) continue;
      if (cls.bases.some((b) => isDjangoModelBase(b) || models.has(lastSegment(b)))) {
        models.add(cls.name);
        changed = true;
      }
    }
  }
  return classes.filter((c) => models.has(c.name));
}

function isDjangoModelBase(base: string): boolean {
  return DJANGO_MODEL_BASES.has(lastSegment(base));
}

/** Django registra los modelos desde el módulo `models` de cada app: `models.py` o `models/`. */
function isDjangoModelsModule(filePath: string): boolean {
  const name = path.posix.basename(filePath);
  return name === "models.py" || path.posix.basename(path.posix.dirname(filePath)) === "models";
}

function lastSegment(dotted: string): string {
  return dotted.split(".").at(-1) ?? dotted;
}

/** `table:<carpeta de la app>.<Modelo>`: la carpeta es única en el repo. */
function djangoTableId(model: PyEntry): string {
  return makeId("table", `${model.appDir === "" ? "" : `${model.appDir}.`}${model.name}`);
}

function django(classes: readonly PyEntry[], out: Resolved): void {
  const models = djangoModels(classes).filter((c) => !c.abstract);
  const tables = new Map<PyEntry, string>();
  for (const model of models) {
    const id = djangoTableId(model);
    tables.set(model, id);
    out.tables.push({
      id,
      name: model.name,
      owner: model.owner,
      family: "django",
      path: model.path,
      line: model.line,
    });
  }
  for (const [model, from] of tables) {
    for (const relation of model.relations) {
      if (!DJANGO_RELATION_FIELDS.has(relation.fn)) continue;
      const target = djangoTarget(relation, model, models);
      const to = target ? tables.get(target) : undefined;
      // Una relación consigo mismo (`"self"`) no se dibuja: el contrato no admite esa arista.
      if (to !== undefined && to !== from) out.relations.push({ from, to });
    }
  }
}

/** Destino de `ForeignKey(Model)`, `ForeignKey("app.Model")`, `"self"` o `to=…`. */
function djangoTarget(
  relation: RawRelation,
  model: PyEntry,
  models: readonly PyEntry[],
): PyEntry | undefined {
  const raw = relation.keywords.get("to") ?? relation.arg?.value;
  if (raw === undefined) return undefined;
  if (raw === "self") return model;
  const isString = relation.keywords.has("to") || relation.arg?.kind === "string";
  const parts = raw.split(".");
  const name = parts.at(-1) ?? "";
  if (!IDENTIFIER.test(name)) return undefined;
  if (isString && parts.length === 2) {
    const label = parts[0];
    return unique(models.filter((m) => m.name === name && path.posix.basename(m.appDir) === label));
  }
  const sameApp = models.filter((m) => m.name === name && m.appDir === model.appDir);
  return unique(sameApp) ?? unique(models.filter((m) => m.name === name));
}

/** Tablas de SQLAlchemy (`__tablename__`) y SQLModel (`table=True`). */
function sqlalchemy(classes: readonly PyEntry[], owner: string, out: Resolved): void {
  const tables = new Map<string, { cls: PyEntry; id: string }>();
  for (const cls of classes) {
    const name = cls.tablename ?? (cls.tableKeyword ? cls.name.toLowerCase() : undefined);
    if (name === undefined || tables.has(name)) continue;
    const id = makeId("table", owner, name);
    tables.set(name, { cls, id });
    out.tables.push({ id, name, owner, family: "sqlalchemy", path: cls.path, line: cls.line });
  }
  const byClass = new Map([...tables.values()].map((t) => [t.cls.name, t.id] as const));
  for (const { cls, id } of tables.values()) {
    for (const relation of cls.relations) {
      const target = sqlalchemyTarget(relation, tables, byClass);
      if (target !== undefined && target !== id) out.relations.push({ from: id, to: target });
    }
  }
}

/** `ForeignKey("tabla.col")`, `Field(foreign_key="tabla.col")` o `relationship("Clase")`. */
function sqlalchemyTarget(
  relation: RawRelation,
  tables: ReadonlyMap<string, { id: string }>,
  byClass: ReadonlyMap<string, string>,
): string | undefined {
  const tableOf = (ref: string | undefined) => tables.get(ref?.split(".")[0] ?? "")?.id;
  if (relation.fn === "ForeignKey" && relation.arg?.kind === "string")
    return tableOf(relation.arg.value);
  if (relation.fn === "Field") return tableOf(relation.keywords.get("foreign_key"));
  if (relation.fn === "relationship" || relation.fn === "Relationship") {
    const name = relation.arg?.value.split(".").at(-1);
    return name === undefined ? undefined : byClass.get(name);
  }
  return undefined;
}

function drizzleOwner(tables: readonly DrizzleEntry[], owner: string, out: Resolved): void {
  const ids = new Map<DrizzleEntry, string>();
  const used = new Set<string>();
  for (const table of tables) {
    const id = makeId("table", owner, table.table);
    if (used.has(id)) continue;
    used.add(id);
    ids.set(table, id);
    out.tables.push({
      id,
      name: table.table,
      owner,
      family: "drizzle",
      path: table.path,
      line: table.line,
    });
  }
  for (const [table, from] of ids) {
    for (const variable of table.references) {
      const candidates = [...ids].filter(([t]) => t.variable === variable);
      const target =
        unique(candidates.filter(([t]) => t.path === table.path)) ?? unique(candidates);
      if (target !== undefined && target[1] !== from) out.relations.push({ from, to: target[1] });
    }
  }
}

/** App de Django con modelos y sin `migrations/`. */
function djangoWithoutMigrations(
  python: readonly PyEntry[],
  families: ReadonlyMap<string, ReadonlySet<ModelFamily>>,
  repo: RepoReader,
): Hit[] {
  const directories = new Set(repo.directories());
  const hits: Hit[] = [];
  const seen = new Set<string>();
  const models: PyEntry[] = [];
  for (const [owner, classes] of groupBy(python, (c) => c.owner)) {
    if (families.get(owner)?.has("django")) models.push(...djangoModels(classes));
  }
  for (const model of models.filter((c) => !c.abstract)) {
    if (seen.has(model.appDir)) continue;
    seen.add(model.appDir);
    const folder = model.appDir === "" ? "migrations" : `${model.appDir}/migrations`;
    if (directories.has(folder)) continue;
    hits.push({
      owner: model.owner,
      ruleId: "data/django-no-migrations",
      severity: "warn",
      message: "App de Django con modelos y sin carpeta migrations/",
      path: model.path,
    });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

function toResult(
  hits: Hit[],
  resolved: Resolved,
  source: string,
  limits: CodeLimits,
  diagnostics: Pick<Diagnostics, "warn">,
): LensResult {
  let truncated = false;
  // Tablas: como mucho `MAX_TABLES_PER_NODE` por contenedor, por id (determinista).
  const nodes: NodeDraft[] = [];
  const kept = new Set<string>();
  const byOwner = groupBy(resolved.tables, (t) => t.owner);
  for (const [owner, tables] of [...byOwner].toSorted(([a], [b]) => compare(a, b))) {
    const sorted = tables.toSorted((a, b) => compare(a.id, b.id));
    if (sorted.length > MAX_TABLES_PER_NODE) {
      diagnostics.warn("code-limit", `${owner}: máximo ${MAX_TABLES_PER_NODE} tablas`);
      truncated = true;
    }
    const families = new Map<ModelFamily, number>();
    for (const table of sorted) families.set(table.family, (families.get(table.family) ?? 0) + 1);
    for (const [family, count] of [...families].toSorted(([a], [b]) => compare(a, b))) {
      const noun = family === "django" ? ["modelo", "modelos"] : ["tabla", "tablas"];
      hits.push({
        owner,
        ruleId: `data/tables-${family}`,
        severity: "ok",
        message: `${FAMILY_LABELS[family]}: ${plural(count, noun[0] ?? "", noun[1] ?? "")}`,
      });
    }
    const rls = sorted.filter((t) => t.rls === true).length;
    if (rls > 0) {
      hits.push({
        owner,
        ruleId: "data/sql-rls",
        severity: "ok",
        message: `RLS: ${plural(rls, "tabla", "tablas")}`,
      });
    }
    for (const table of sorted.slice(0, MAX_TABLES_PER_NODE)) {
      kept.add(table.id);
      nodes.push({
        id: table.id,
        kind: "table",
        name: table.name,
        parentId: owner,
        location: { repo: source, path: table.path, line: table.line },
      });
      hits.push({
        owner: table.id,
        ruleId: `data/table-${table.family}`,
        severity: "ok",
        message:
          table.family === "django"
            ? "Modelo de Django"
            : `Tabla de ${FAMILY_LABELS[table.family]}`,
        path: table.path,
        line: table.line,
      });
      if (table.rls === true) {
        hits.push({
          owner: table.id,
          ruleId: "data/table-rls",
          severity: "ok",
          message: "RLS activado",
        });
      }
    }
  }
  const edges: Edge[] = [];
  const edgeKeys = new Set<string>();
  for (const { from, to } of resolved.relations) {
    if (!kept.has(from) || !kept.has(to)) continue;
    const key = `${from}\0${to}`;
    if (edgeKeys.has(key)) continue;
    if (edges.length >= MAX_RELATIONS) {
      diagnostics.warn("code-limit", `máximo ${MAX_RELATIONS} relaciones entre tablas`);
      truncated = true;
      break;
    }
    edgeKeys.add(key);
    edges.push({ from, to, kind: "fk" });
  }

  const findings: Finding[] = [];
  const seen = new Set<string>();
  const perNode = new Map<string, number>();
  for (const hit of hits) {
    const key = [hit.owner, hit.ruleId, hit.path ?? "", hit.line ?? 0, hit.message].join("\0");
    if (seen.has(key)) continue;
    seen.add(key);
    const used = perNode.get(hit.owner) ?? 0;
    perNode.set(hit.owner, used + 1);
    if (used === limits.maxFindingsPerNode) {
      diagnostics.warn("code-limit", `${hit.owner}: máximo ${limits.maxFindingsPerNode} hallazgos`);
      truncated = true;
    }
    if (used >= limits.maxFindingsPerNode) continue;
    // Un hallazgo de una tabla que no se dibuja se pierde con ella.
    if (hit.owner.startsWith("table:") && !kept.has(hit.owner)) continue;
    findings.push({
      nodeId: hit.owner,
      lens: "data",
      severity: hit.severity,
      message: hit.message,
      ruleId: hit.ruleId,
      ...(hit.path === undefined
        ? {}
        : {
            location: {
              repo: source,
              path: hit.path,
              ...(hit.line === undefined ? {} : { line: hit.line }),
            },
          }),
    });
  }
  return {
    nodes,
    edges: edges.toSorted((a, b) => compare(a.from, b.from) || compare(a.to, b.to)),
    findings,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k) ?? [];
    list.push(item);
    groups.set(k, list);
  }
  return groups;
}

function unique<T>(items: readonly T[]): T | undefined {
  return items.length === 1 ? items[0] : undefined;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
