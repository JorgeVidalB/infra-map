import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// Modelo de datos de la fase 6 (ADR-005 y ADR-032, A7–A10).
//
// - Todas las tablas de un workspace llevan `workspace_id`, y sus índices empiezan por él.
// - Las tablas hijas apuntan a su proyecto con una clave compuesta (workspace_id, project_id): un
//   repositorio o un análisis no puede colgar de un proyecto de otro workspace.
// - Cada análisis guarda su graph.json entero e inmutable en JSONB. Las tablas node, edge y finding
//   se derivarán cuando haya consultas que las necesiten.
// - Los ids son UUID v4 generados por Postgres (`gen_random_uuid()`).

// Nombres visibles: de 1 a 100 caracteres. El formato fino lo valida la API.
const NAME_MAX = 100;
// Los repositorios toman el nombre de `analysis.sources` (ShortText del contrato: hasta 200).
export const REPOSITORY_NAME_MAX = 200;
// El mismo máximo que acepta el validador del contrato (DEFAULT_MAX_BYTES en graph-schema).
export const GRAPH_MAX_BYTES = 50 * 1024 * 1024;

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Solo un identificador: la autenticación (diferida a la 7.1) añadirá sus columnas o una tabla de
// identidades que apunte aquí. Así `owner_id` tiene una clave foránea real desde el inicio.
export const appUser = pgTable("app_user", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdAt: createdAt(),
});

export const workspace = pgTable(
  "workspace",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Borrar un usuario no borra en cascada sus workspaces: es una decisión explícita.
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => appUser.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("workspace_owner_id_idx").on(t.ownerId),
    check(
      "workspace_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(NAME_MAX))}`,
    ),
  ],
);

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Destino de las claves compuestas de las tablas hijas.
    unique("project_workspace_id_id_key").on(t.workspaceId, t.id),
    unique("project_workspace_id_name_key").on(t.workspaceId, t.name),
    check(
      "project_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(NAME_MAX))}`,
    ),
  ],
);

export const repository = pgTable(
  "repository",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "repository_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    unique("repository_workspace_id_project_id_name_key").on(t.workspaceId, t.projectId, t.name),
    check(
      "repository_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(REPOSITORY_NAME_MAX))}`,
    ),
  ],
);

export const analysisRun = pgTable(
  "analysis_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    // Versión del contrato con la que se generó el grafo (por ejemplo, "0.4.0").
    schemaVersion: text("schema_version").notNull(),
    graph: jsonb("graph").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    // SHA-256 del graph.json recibido, en hexadecimal: detecta subidas repetidas.
    sha256: text("sha256").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "analysis_run_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    // La lectura principal: el último análisis de un proyecto.
    index("analysis_run_workspace_project_created_idx").on(
      t.workspaceId,
      t.projectId,
      t.createdAt.desc(),
    ),
    check(
      "analysis_run_schema_version_format",
      sql`${t.schemaVersion} ~ '^[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}$'`,
    ),
    check(
      "analysis_run_size_bytes_range",
      sql`${t.sizeBytes} between 1 and ${sql.raw(String(GRAPH_MAX_BYTES))}`,
    ),
    check("analysis_run_sha256_format", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("analysis_run_graph_object", sql`jsonb_typeof(${t.graph}) = 'object'`),
  ],
);

// Tokens de API por workspace (ADR-033, B1). Solo se guarda el SHA-256 del token: el token se
// muestra una vez al crearlo. Caducidad obligatoria; revocar es poner `revoked_at`.
export const TOKEN_SCOPES = ["read", "write"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export const apiToken = pgTable(
  "api_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique("api_token_token_hash_key"),
    scopes: text("scopes").array().notNull().$type<TokenScope[]>(),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("api_token_workspace_id_idx").on(t.workspaceId),
    check(
      "api_token_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(NAME_MAX))}`,
    ),
    check("api_token_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "api_token_scopes_valid",
      sql`cardinality(${t.scopes}) >= 1 and ${t.scopes} <@ array['read', 'write']::text[]`,
    ),
    check("api_token_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);
