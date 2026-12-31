import { FIXABLE_RULE_IDS, type FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { type Light, LIGHTS } from "@infra-map/graph-schema/problems";
import type { ReviewDraft, ReviewReport } from "@infra-map/graph-schema/review-report";
import type { MapEdit } from "@infra-map/override";
import { TEMPLATE_IDS, type TemplateId } from "@infra-map/templates";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { DeliveryContent } from "../domain/delivery.ts";

// Modelo de datos (ADR-005 y ADR-032, A7–A10; personas, roles y RLS, ADR-053).
//
// - Todas las tablas de un workspace llevan `workspace_id`, y sus índices empiezan por él.
// - Las tablas hijas apuntan a su proyecto con una clave compuesta (workspace_id, project_id): un
//   repositorio o un análisis no puede colgar de un proyecto de otro workspace.
// - Cada análisis guarda su graph.json entero e inmutable en JSONB. Las tablas node, edge y finding
//   se derivarán cuando haya consultas que las necesiten.
// - Los ids son UUID v4 generados por Postgres (`gen_random_uuid()`).
// - Todas las tablas tienen RLS: el rol de la API solo ve las filas del ámbito que fija `withScope`
//   (scope.ts). Una tabla nueva necesita su política, o la API no verá ninguna fila (un test exige
//   que todas tengan RLS). El dueño del esquema no está sujeto: solo migra y administra.

// Nombres visibles: de 1 a 100 caracteres. El formato fino lo valida la API.
const NAME_MAX = 100;
// Los repositorios toman el nombre de `analysis.sources` (ShortText del contrato: hasta 200).
export const REPOSITORY_NAME_MAX = 200;
// El mismo máximo que acepta el validador del contrato (DEFAULT_MAX_BYTES en graph-schema).
export const GRAPH_MAX_BYTES = 50 * 1024 * 1024;

const SHA256_HEX = sql.raw("'^[0-9a-f]{64}$'");
// Tareas (ADR-064).
export const TASK_TITLE_MAX = 200;
export const TASK_DETAIL_MAX = 5000;
// Traspaso (ADR-065).
export const HANDOVER_ACCOUNT_MAX = 200;
export const HANDOVER_NOTE_MAX = 500;

// SHA-1 o, en repositorios nuevos, SHA-256.
const COMMIT_SHA = sql.raw("'^[0-9a-f]{40}([0-9a-f]{24})?$'");
const BASE64URL_KEY = sql.raw("'^[A-Za-z0-9_-]+$'");

// Correo ya en minúsculas; el formato fino lo valida la API.
const PERSON_NAME_MAX = 200;
function emailCheck(column: AnyPgColumn) {
  return sql`char_length(${column}) <= 254 and ${column} = lower(${column}) and ${column} ~ '^[^[:space:]@]+@[^[:space:]@]+$'`;
}

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// Ámbito de la transacción (scope.ts). Sin fijar, o vacío, vale NULL y ninguna fila coincide.
const scopeWorkspace = sql.raw("nullif(current_setting('app.workspace_id', true), '')::uuid");
const scopeUser = sql.raw("nullif(current_setting('app.user_id', true), '')::uuid");
const scopeSecret = sql.raw("nullif(current_setting('app.secret_hash', true), '')");
const scopeQueue = sql.raw("current_setting('app.queue', true) = 'on'");
const scopeCredential = sql.raw("nullif(current_setting('app.credential_id', true), '')");

// Leer y escribir solo filas del workspace en curso (sin `withCheck`, `using` vale para las dos).
function inWorkspace(name: string, column: AnyPgColumn) {
  return pgPolicy(name, { using: sql`${column} = ${scopeWorkspace}` });
}

// Personas con cuenta. El correo es el de su invitación, en minúsculas: una etiqueta sin verificar,
// que no es única ni sirve para entrar (ADR-054, P3).
export const appUser = pgTable(
  "app_user",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name"),
    // Quien recibe el workspace de un proyecto entregado no puede crear otros (ADR-065, C2).
    canCreateWorkspaces: boolean("can_create_workspaces").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check("app_user_email_format", emailCheck(t.email)),
    check(
      "app_user_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(PERSON_NAME_MAX))}`,
    ),
    pgPolicy("app_user_self", { using: sql`${t.id} = ${scopeUser}` }),
    // La lista de miembros: las personas del workspace en curso, solo lectura.
    pgPolicy("app_user_members", {
      for: "select",
      using: sql`exists (select 1 from "membership" m where m.user_id = ${t.id} and m.workspace_id = ${scopeWorkspace})`,
    }),
  ],
);

// Llaves de acceso de una persona (ADR-054). Solo la clave pública: con esta tabla no se puede entrar.
export const passkey = pgTable(
  "passkey",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // Los dos en base64url. WebAuthn limita el identificador a 1023 bytes.
    credentialId: text("credential_id").notNull().unique("passkey_credential_id_key"),
    publicKey: text("public_key").notNull(),
    // Contador de usos de la llave; muchas lo dejan siempre en 0.
    counter: bigint("counter", { mode: "number" }).notNull(),
    // Cómo se habla con la llave (usb, internal, hybrid…): pistas para el navegador.
    transports: text("transports").array().notNull(),
    // Copiada en la cuenta de la persona (iCloud, Google…): no se pierde con el dispositivo.
    backedUp: boolean("backed_up").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    index("passkey_user_id_idx").on(t.userId),
    check(
      "passkey_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(NAME_MAX))}`,
    ),
    check("passkey_credential_id_format", sql`${t.credentialId} ~ ${BASE64URL_KEY}`),
    check("passkey_public_key_format", sql`${t.publicKey} ~ ${BASE64URL_KEY}`),
    check("passkey_counter_range", sql`${t.counter} between 0 and 4294967295`),
    pgPolicy("passkey_self", { using: sql`${t.userId} = ${scopeUser}` }),
    // Al entrar solo se conoce la llave.
    pgPolicy("passkey_lookup", {
      for: "select",
      using: sql`${t.credentialId} = ${scopeCredential}`,
    }),
  ],
);

// Reto de un solo uso que firma la llave: sin él, una respuesta copiada serviría otra vez. Se guarda
// su hash y se borra al usarlo.
export const CHALLENGE_PURPOSES = ["login", "signup", "add"] as const;
export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number];

export const passkeyChallenge = pgTable(
  "passkey_challenge",
  {
    challengeHash: text("challenge_hash").primaryKey(),
    purpose: text("purpose").notNull().$type<ChallengePurpose>(),
    // Persona de la llave nueva. Sin clave foránea: en el alta todavía no existe.
    userId: uuid("user_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("passkey_challenge_expires_at_idx").on(t.expiresAt),
    check("passkey_challenge_hash_format", sql`${t.challengeHash} ~ ${SHA256_HEX}`),
    check("passkey_challenge_purpose_valid", sql`${t.purpose} in ('login', 'signup', 'add')`),
    check(
      "passkey_challenge_user_id_present",
      sql`(${t.purpose} = 'login') = (${t.userId} is null)`,
    ),
    // Los caducados los ve cualquier ámbito, para que cada petición nueva los limpie.
    pgPolicy("passkey_challenge_current", {
      using: sql`${t.challengeHash} = ${scopeSecret} or ${t.expiresAt} <= now()`,
      withCheck: sql`${t.challengeHash} = ${scopeSecret}`,
    }),
  ],
);

// Códigos de un solo uso para entrar sin llave. Solo su SHA-256; usarlo es borrar la fila.
export const recoveryCode = pgTable(
  "recovery_code",
  {
    codeHash: text("code_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    // Vacío en los que guarda la persona; con fecha en los que da el comando `admin`.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    index("recovery_code_user_id_idx").on(t.userId),
    check("recovery_code_hash_format", sql`${t.codeHash} ~ ${SHA256_HEX}`),
    pgPolicy("recovery_code_self", { using: sql`${t.userId} = ${scopeUser}` }),
    pgPolicy("recovery_code_lookup", {
      for: "select",
      using: sql`${t.codeHash} = ${scopeSecret}`,
    }),
  ],
);

// Sesión de la web (ADR-049, U3). Solo el SHA-256 del identificador que va en la cookie. Cerrar
// sesión borra la fila. `expires_at` es el límite absoluto; la inactividad se mide con
// `last_used_at`.
export const userSession = pgTable(
  "user_session",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    sessionHash: text("session_hash").notNull().unique("user_session_session_hash_key"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("user_session_user_id_idx").on(t.userId),
    check("user_session_session_hash_format", sql`${t.sessionHash} ~ ${SHA256_HEX}`),
    check("user_session_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    pgPolicy("user_session_self", { using: sql`${t.userId} = ${scopeUser}` }),
    pgPolicy("user_session_lookup", {
      for: "select",
      using: sql`${t.sessionHash} = ${scopeSecret}`,
    }),
  ],
);

export const workspace = pgTable(
  "workspace",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "workspace_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(NAME_MAX))}`,
    ),
    inWorkspace("workspace_current", t.id),
    pgPolicy("workspace_member", {
      for: "select",
      using: sql`exists (select 1 from "membership" m where m.workspace_id = ${t.id} and m.user_id = ${scopeUser})`,
    }),
  ],
);

// Miembros y su rol (ADR-049, U5). Es la única fuente de quién es dueño.
export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];
const ROLE_LIST = sql.raw("('owner', 'editor', 'viewer')");

export const membership = pgTable(
  "membership",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Borrar a una persona exige sacarla antes de sus workspaces: podría ser la única dueña.
    userId: uuid("user_id")
      .notNull()
      .references(() => appUser.id, { onDelete: "restrict" }),
    role: text("role").notNull().$type<Role>(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "membership_pkey", columns: [t.workspaceId, t.userId] }),
    index("membership_user_id_idx").on(t.userId),
    check("membership_role_valid", sql`${t.role} in ${ROLE_LIST}`),
    inWorkspace("membership_workspace", t.workspaceId),
    // Mis workspaces: cada persona ve sus propias filas, sin poder cambiarlas.
    pgPolicy("membership_self", { for: "select", using: sql`${t.userId} = ${scopeUser}` }),
  ],
);

// Invitación de un solo uso. El correo dice para quién es; quien tiene el enlace la acepta. Solo se guarda el SHA-256 del enlace; revocarla es
// borrar la fila.
export const invitation = pgTable(
  "invitation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull().$type<Role>(),
    tokenHash: text("token_hash").notNull().unique("invitation_token_hash_key"),
    // Vacío si la creó el comando `admin`.
    invitedBy: uuid("invited_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [
    index("invitation_workspace_id_idx").on(t.workspaceId),
    index("invitation_invited_by_idx").on(t.invitedBy),
    check("invitation_email_format", emailCheck(t.email)),
    check("invitation_role_valid", sql`${t.role} in ${ROLE_LIST}`),
    check("invitation_token_hash_format", sql`${t.tokenHash} ~ ${SHA256_HEX}`),
    check("invitation_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    inWorkspace("invitation_workspace", t.workspaceId),
    pgPolicy("invitation_lookup", { for: "select", using: sql`${t.tokenHash} = ${scopeSecret}` }),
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
    // Número de la última entrega (ADR-065); no baja al borrarla.
    lastDelivery: integer("last_delivery").notNull().default(0),
    // Lo mismo con el informe de revisión (ADR-068).
    lastReview: integer("last_review").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    // Destino de las claves compuestas de las tablas hijas.
    unique("project_workspace_id_id_key").on(t.workspaceId, t.id),
    unique("project_workspace_id_name_key").on(t.workspaceId, t.name),
    inWorkspace("project_workspace", t.workspaceId),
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
    inWorkspace("repository_workspace", t.workspaceId),
    check(
      "repository_name_length",
      sql`char_length(${t.name}) between 1 and ${sql.raw(String(REPOSITORY_NAME_MAX))}`,
    ),
  ],
);

// GitHub (ADR-055). El id de GitHub no cambia aunque el repositorio se renombre; el nombre completo
// (`dueño/repo`) solo se muestra.
const GITHUB_FULL_NAME = sql.raw("'^[A-Za-z0-9_-]{1,100}/[A-Za-z0-9._-]{1,100}$'");
const githubId = () => bigint("github_id", { mode: "number" }).notNull();
const installationId = () => bigint("installation_id", { mode: "number" }).notNull();
const quoted = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

export const REPOSITORY_ACCESS = ["ok", "suspended", "removed"] as const;
export type RepositoryAccessState = (typeof REPOSITORY_ACCESS)[number];

// Repositorio de GitHub conectado a un proyecto: como mucho uno por proyecto, y una vez por
// workspace. `repository` guarda otra cosa: los nombres que aparecen en los grafos subidos.
export const githubRepository = pgTable(
  "github_repository",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    githubId: githubId(),
    installationId: installationId(),
    // Instalación de la app que propone cambios (ADR-060); vacía si un dueño no la ha activado.
    editorInstallationId: bigint("editor_installation_id", { mode: "number" }),
    fullName: text("full_name").notNull(),
    // Último commit que se intentó analizar, aunque fallara (ADR-057): uno igual no es código nuevo.
    seenCommitSha: text("seen_commit_sha"),
    // Permiso en GitHub, según la última vez que se preguntó (ADR-057, K5). De `removed` solo se sale
    // si un dueño conecta el repositorio otra vez.
    access: text("access").notNull().default("ok").$type<RepositoryAccessState>(),
    connectedBy: uuid("connected_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "github_repository_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    unique("github_repository_workspace_id_project_id_key").on(t.workspaceId, t.projectId),
    unique("github_repository_workspace_id_github_id_key").on(t.workspaceId, t.githubId),
    index("github_repository_connected_by_idx").on(t.connectedBy),
    check("github_repository_ids_positive", sql`${t.githubId} > 0 and ${t.installationId} > 0`),
    check("github_repository_editor_id_positive", sql`${t.editorInstallationId} > 0`),
    check("github_repository_full_name_format", sql`${t.fullName} ~ ${GITHUB_FULL_NAME}`),
    check("github_repository_access_valid", sql`${t.access} in (${quoted(REPOSITORY_ACCESS)})`),
    check("github_repository_seen_commit_sha_format", sql`${t.seenCommitSha} ~ ${COMMIT_SHA}`),
    inWorkspace("github_repository_workspace", t.workspaceId),
    // El repaso pregunta por los de todos los workspaces, sin poder cambiarlos.
    pgPolicy("github_repository_queue_read", { for: "select", using: scopeQueue }),
  ],
);

// Repositorios que GitHub confirmó que una persona puede ver: lo único que puede conectar. Dura una
// hora y solo la ve esa persona en ese workspace; si sale de él, se borra.
export const githubOffer = pgTable(
  "github_offer",
  {
    workspaceId: uuid("workspace_id").notNull(),
    userId: uuid("user_id").notNull(),
    githubId: githubId(),
    installationId: installationId(),
    fullName: text("full_name").notNull(),
    private: boolean("private").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ name: "github_offer_pkey", columns: [t.workspaceId, t.userId, t.githubId] }),
    foreignKey({
      name: "github_offer_membership_fk",
      columns: [t.workspaceId, t.userId],
      foreignColumns: [membership.workspaceId, membership.userId],
    }).onDelete("cascade"),
    index("github_offer_expires_at_idx").on(t.expiresAt),
    check("github_offer_ids_positive", sql`${t.githubId} > 0 and ${t.installationId} > 0`),
    check("github_offer_full_name_format", sql`${t.fullName} ~ ${GITHUB_FULL_NAME}`),
    // Las caducadas las ve cualquier ámbito, para que cada lista nueva las limpie.
    pgPolicy("github_offer_current", {
      using: sql`(${t.workspaceId} = ${scopeWorkspace} and ${t.userId} = ${scopeUser}) or ${t.expiresAt} <= now()`,
      withCheck: sql`${t.workspaceId} = ${scopeWorkspace} and ${t.userId} = ${scopeUser}`,
    }),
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
    // Resumen de su informe (ADR-064, T9), para la lista de proyectos. Vacío en los mapas de antes.
    light: text("light").$type<Light>(),
    problemCount: integer("problem_count"),
    urgentCount: integer("urgent_count"),
    // Commit analizado, si lo analizó el servidor (ADR-056); vacío en lo que sube la CLI.
    commitSha: text("commit_sha"),
    // Con qué versión del analizador se hizo (ADR-066, H6). Vacía en los mapas de antes.
    analyzerVersion: text("analyzer_version"),
    // Las reglas que se le aplicaron (ADR-070): si faltan las de ahora, su verde ya no vale. Vacías en los mapas de antes.
    rules: text("rules").array(),
    // Qué cambió respecto al mapa anterior (ADR-066). Vacío en el primero y en los mapas de antes.
    nodesAdded: integer("nodes_added"),
    nodesRemoved: integer("nodes_removed"),
    nodesChanged: integer("nodes_changed"),
    edgesAdded: integer("edges_added"),
    edgesRemoved: integer("edges_removed"),
    problemsAdded: integer("problems_added"),
    problemsRemoved: integer("problems_removed"),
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
    check("analysis_run_light_valid", sql`${t.light} in (${quoted(LIGHTS)})`),
    check(
      "analysis_run_health_complete",
      sql`num_nulls(${t.light}, ${t.problemCount}, ${t.urgentCount}) in (0, 3)`,
    ),
    check(
      "analysis_run_problem_counts",
      sql`${t.urgentCount} >= 0 and ${t.problemCount} >= ${t.urgentCount}`,
    ),
    check(
      "analysis_run_changes_complete",
      sql`num_nulls(${t.nodesAdded}, ${t.nodesRemoved}, ${t.nodesChanged}, ${t.edgesAdded}, ${t.edgesRemoved}, ${t.problemsAdded}, ${t.problemsRemoved}) in (0, 7)`,
    ),
    check(
      "analysis_run_changes_positive",
      sql`least(${t.nodesAdded}, ${t.nodesRemoved}, ${t.nodesChanged}, ${t.edgesAdded}, ${t.edgesRemoved}, ${t.problemsAdded}, ${t.problemsRemoved}) >= 0`,
    ),
    check("analysis_run_analyzer_version_size", sql`length(${t.analyzerVersion}) <= 200`),
    check("analysis_run_commit_sha_format", sql`${t.commitSha} ~ ${COMMIT_SHA}`),
    check("analysis_run_sha256_format", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    inWorkspace("analysis_run_workspace", t.workspaceId),
    check("analysis_run_graph_object", sql`jsonb_typeof(${t.graph}) = 'object'`),
  ],
);

// Análisis en segundo plano (ADR-056, J7): la cola y, a la vez, el estado que se ve en la web. Como
// mucho una fila por proyecto: pedir otro análisis sustituye a la terminada. Cuelga del repositorio
// conectado, así que desconectarlo o borrar el proyecto cancela el trabajo.
export const JOB_STATES = ["queued", "running", "done", "failed"] as const;
export type JobState = (typeof JOB_STATES)[number];

/** Por qué falló. Siempre un código fijo: el texto lo pone la web. */
export const JOB_ERRORS = [
  // GitHub ya no deja leer el repositorio.
  "no_access",
  // No tiene ningún commit.
  "empty",
  "too_large",
  "timeout",
  // GitHub no respondió, o la descarga se cortó.
  "github",
  // El proyecto tenía el máximo de análisis guardados. Desde ADR-057 ya no ocurre; queda en filas
  // antiguas.
  "history_full",
  "internal",
] as const;
export type JobError = (typeof JOB_ERRORS)[number];

export const analysisJob = pgTable(
  "analysis_job",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    state: text("state").notNull().default("queued").$type<JobState>(),
    attempts: integer("attempts").notNull().default(0),
    error: text("error").$type<JobError>(),
    // Terminó sin mapa nuevo porque el código es el mismo.
    unchanged: boolean("unchanged").notNull().default(false),
    // Llegó código nuevo mientras corría: al terminar, vuelve a la cola (ADR-057).
    again: boolean("again").notNull().default(false),
    // SHA-256 de la clave de un solo uso del proceso; solo mientras corre.
    secretHash: text("secret_hash").unique("analysis_job_secret_hash_key"),
    // Commit que el proceso está analizando. Vacío hasta que pide el trabajo, cosa que hace una vez.
    commitSha: text("commit_sha"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdAt: createdAt(),
    // En cola, no empieza antes de esto (reintentos y descanso entre análisis automáticos).
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    // Corriendo, pasado esto se da por perdido.
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "analysis_job_repository_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [githubRepository.workspaceId, githubRepository.projectId],
    }).onDelete("cascade"),
    unique("analysis_job_workspace_id_project_id_key").on(t.workspaceId, t.projectId),
    index("analysis_job_state_run_after_idx").on(t.state, t.runAfter),
    check("analysis_job_state_valid", sql`${t.state} in (${quoted(JOB_STATES)})`),
    check("analysis_job_error_valid", sql`${t.error} in (${quoted(JOB_ERRORS)})`),
    check("analysis_job_error_present", sql`(${t.state} = 'failed') = (${t.error} is not null)`),
    check("analysis_job_attempts_range", sql`${t.attempts} between 0 and 100`),
    check("analysis_job_secret_hash_format", sql`${t.secretHash} ~ ${SHA256_HEX}`),
    check("analysis_job_commit_sha_format", sql`${t.commitSha} ~ ${COMMIT_SHA}`),
    check(
      "analysis_job_running_present",
      sql`(${t.state} = 'running') = (${t.secretHash} is not null) and (${t.state} = 'running') = (${t.leaseUntil} is not null)`,
    ),
    check(
      "analysis_job_finished_present",
      sql`(${t.state} in ('done', 'failed')) = (${t.finishedAt} is not null)`,
    ),
    inWorkspace("analysis_job_workspace", t.workspaceId),
    // Quien reparte la cola la ve entera, pero no puede crear ni borrar trabajos.
    pgPolicy("analysis_job_queue_read", { for: "select", using: scopeQueue }),
    pgPolicy("analysis_job_queue_update", { for: "update", using: scopeQueue }),
    // El proceso solo conoce su clave.
    pgPolicy("analysis_job_lookup", {
      for: "select",
      using: sql`${t.secretHash} = ${scopeSecret}`,
    }),
  ],
);

// Tokens de API por workspace (ADR-033, B1). Solo se guarda el SHA-256 del token: el token se
// muestra una vez al crearlo. Caducidad obligatoria; revocar es poner `revoked_at`.
export const TOKEN_SCOPES = ["read", "write"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

// Último resultado de cada comprobación de GitHub Actions en la rama por defecto (ADR-059). Una fila por
// repositorio conectado, sin historial: el estado cambia aunque el código no, así que no va en el mapa.
export const CHECK_STATES = ["ok", "failed", "running", "stopped"] as const;
export type CheckState = (typeof CHECK_STATES)[number];
export interface RepositoryCheck {
  /** Id del workflow en GitHub. */
  readonly id: number;
  readonly name: string;
  readonly state: CheckState;
  /** Id de la ejecución, para el enlace. */
  readonly runId: number;
  /** Cuándo cambió por última vez. */
  readonly at: string;
}

export const repositoryChecks = pgTable(
  "repository_checks",
  {
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    // Falso si la cuenta de GitHub no ha aprobado `actions: read`; entonces no hay comprobaciones.
    allowed: boolean("allowed").notNull(),
    items: jsonb("items").notNull().$type<readonly RepositoryCheck[]>(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: "repository_checks_pkey", columns: [t.workspaceId, t.projectId] }),
    foreignKey({
      name: "repository_checks_repository_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [githubRepository.workspaceId, githubRepository.projectId],
    }).onDelete("cascade"),
    check(
      "repository_checks_items_size",
      sql`jsonb_typeof(${t.items}) = 'array' and pg_column_size(${t.items}) <= 16384`,
    ),
    inWorkspace("repository_checks_workspace", t.workspaceId),
  ],
);

// Cambios del mapa propuestos por PR (ADR-060). Una fila por propuesta: quién la hizo, qué cambia y cómo
// está su PR. Como mucho una sin terminar por proyecto.
export const PROPOSAL_STATES = ["creating", "open", "merged", "closed"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

export const mapProposal = pgTable(
  "map_proposal",
  {
    // También da nombre a su rama: `infra-map/<id>`.
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    state: text("state").notNull().default("creating").$type<ProposalState>(),
    // Número del PR; vacío mientras se crea.
    number: integer("number"),
    edits: jsonb("edits").notNull().$type<readonly MapEdit[]>(),
    // Comprobaciones de GitHub Actions del PR, como en `repository_checks`.
    checks: jsonb("checks").notNull().default([]).$type<readonly RepositoryCheck[]>(),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "map_proposal_repository_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [githubRepository.workspaceId, githubRepository.projectId],
    }).onDelete("cascade"),
    uniqueIndex("map_proposal_unfinished_key")
      .on(t.workspaceId, t.projectId)
      .where(sql`${t.state} in ('creating', 'open')`),
    index("map_proposal_project_created_idx").on(t.workspaceId, t.projectId, t.createdAt.desc()),
    index("map_proposal_created_by_idx").on(t.createdBy),
    check("map_proposal_state_valid", sql`${t.state} in (${quoted(PROPOSAL_STATES)})`),
    check(
      "map_proposal_number_present",
      sql`(${t.state} = 'creating') = (${t.number} is null) and ${t.number} > 0`,
    ),
    check(
      "map_proposal_edits_size",
      sql`jsonb_typeof(${t.edits}) = 'array' and pg_column_size(${t.edits}) <= 262144`,
    ),
    check(
      "map_proposal_checks_size",
      sql`jsonb_typeof(${t.checks}) = 'array' and pg_column_size(${t.checks}) <= 16384`,
    ),
    inWorkspace("map_proposal_workspace", t.workspaceId),
  ],
);

// Piezas nuevas propuestas por PR (ADR-062). Como mucho una sin terminar por proyecto.
export const pieceProposal = pgTable(
  "piece_proposal",
  {
    // También da nombre a su rama: `infra-map/<id>`.
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    template: text("template").notNull().$type<TemplateId>(),
    name: text("name").notNull(),
    // Carpeta que la contiene; vacía, la raíz.
    folder: text("folder").notNull(),
    state: text("state").notNull().default("creating").$type<ProposalState>(),
    // Número del PR; vacío mientras se crea.
    number: integer("number"),
    checks: jsonb("checks").notNull().default([]).$type<readonly RepositoryCheck[]>(),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "piece_proposal_repository_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [githubRepository.workspaceId, githubRepository.projectId],
    }).onDelete("cascade"),
    uniqueIndex("piece_proposal_unfinished_key")
      .on(t.workspaceId, t.projectId)
      .where(sql`${t.state} in ('creating', 'open')`),
    index("piece_proposal_project_created_idx").on(t.workspaceId, t.projectId, t.createdAt.desc()),
    index("piece_proposal_created_by_idx").on(t.createdBy),
    check("piece_proposal_template_valid", sql`${t.template} in (${quoted(TEMPLATE_IDS)})`),
    check("piece_proposal_state_valid", sql`${t.state} in (${quoted(PROPOSAL_STATES)})`),
    check("piece_proposal_name_length", sql`char_length(${t.name}) between 1 and 40`),
    check("piece_proposal_folder_length", sql`char_length(${t.folder}) <= 100`),
    check(
      "piece_proposal_number_present",
      sql`(${t.state} = 'creating') = (${t.number} is null) and coalesce(${t.number}, 1) > 0`,
    ),
    check(
      "piece_proposal_checks_size",
      sql`jsonb_typeof(${t.checks}) = 'array' and pg_column_size(${t.checks}) <= 16384`,
    ),
    inWorkspace("piece_proposal_workspace", t.workspaceId),
  ],
);

// Arreglos de avisos por PR (ADR-061). Una fila por arreglo: mientras se prepara es también el trabajo de su
// proceso, con su clave. Como mucho uno sin terminar por proyecto y aviso.
export const FIX_STATES = ["preparing", "open", "merged", "closed", "failed"] as const;
export type FixState = (typeof FIX_STATES)[number];
/** Por qué no se abrió el PR. Siempre un código fijo: el texto lo pone la web. */
export const FIX_ERRORS = [
  "editing_disabled",
  "github",
  // Mirado de cerca, no hay nada que se sepa cambiar solo.
  "nothing_to_fix",
  "timeout",
  "internal",
] as const;
export type FixError = (typeof FIX_ERRORS)[number];
export interface FixFile {
  readonly path: string;
  /** Líneas del aviso en ese archivo. */
  readonly lines: readonly number[];
  /** Las que arregla el PR; vacío hasta que se abre. */
  readonly fixed: readonly number[];
  /** El archivo en `commitSha`; vacío si no se va a tocar. */
  readonly blob: { readonly sha: string; readonly mode: "100644" | "100755" } | null;
}

export const alertFix = pgTable(
  "alert_fix",
  {
    // También da nombre a su rama: `infra-map/<id>`.
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    ruleId: text("rule_id").notNull().$type<FixableRuleId>(),
    state: text("state").notNull().default("preparing").$type<FixState>(),
    error: text("error").$type<FixError>(),
    // Número del PR; vacío hasta que se abre.
    number: integer("number"),
    // Commit del que sale la rama.
    commitSha: text("commit_sha").notNull(),
    files: jsonb("files").notNull().$type<readonly FixFile[]>(),
    // SHA-256 de la clave de su proceso; vacío cuando ya ha entregado el resultado.
    secretHash: text("secret_hash").unique("alert_fix_secret_hash_key"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    checks: jsonb("checks").notNull().default([]).$type<readonly RepositoryCheck[]>(),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "alert_fix_repository_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [githubRepository.workspaceId, githubRepository.projectId],
    }).onDelete("cascade"),
    uniqueIndex("alert_fix_unfinished_key")
      .on(t.workspaceId, t.projectId, t.ruleId)
      .where(sql`${t.state} in ('preparing', 'open')`),
    index("alert_fix_project_created_idx").on(t.workspaceId, t.projectId, t.createdAt.desc()),
    index("alert_fix_created_by_idx").on(t.createdBy),
    check("alert_fix_rule_id_valid", sql`${t.ruleId} in (${quoted(FIXABLE_RULE_IDS)})`),
    check("alert_fix_state_valid", sql`${t.state} in (${quoted(FIX_STATES)})`),
    check("alert_fix_error_valid", sql`${t.error} in (${quoted(FIX_ERRORS)})`),
    check("alert_fix_error_present", sql`(${t.state} = 'failed') = (${t.error} is not null)`),
    check(
      "alert_fix_number_present",
      sql`(${t.state} in ('open', 'merged', 'closed')) = (${t.number} is not null) and coalesce(${t.number}, 1) > 0`,
    ),
    check("alert_fix_commit_sha_format", sql`${t.commitSha} ~ ${COMMIT_SHA}`),
    check("alert_fix_secret_hash_format", sql`${t.secretHash} ~ ${SHA256_HEX}`),
    check(
      "alert_fix_secret_only_preparing",
      sql`${t.secretHash} is null or ${t.state} = 'preparing'`,
    ),
    check(
      "alert_fix_files_size",
      sql`jsonb_typeof(${t.files}) = 'array' and pg_column_size(${t.files}) <= 262144`,
    ),
    check(
      "alert_fix_checks_size",
      sql`jsonb_typeof(${t.checks}) = 'array' and pg_column_size(${t.checks}) <= 16384`,
    ),
    inWorkspace("alert_fix_workspace", t.workspaceId),
    // Para dar su clave a un contenedor de la nube, que solo conoce el id.
    pgPolicy("alert_fix_queue_read", { for: "select", using: scopeQueue }),
    pgPolicy("alert_fix_queue_update", { for: "update", using: scopeQueue }),
    // El proceso solo conoce su clave.
    pgPolicy("alert_fix_lookup", { for: "select", using: sql`${t.secretHash} = ${scopeSecret}` }),
  ],
);

// Tareas de un proyecto (ADR-064): pedidos del cliente y problemas del informe.
export const TASK_KINDS = ["request", "problem"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const TASK_PRIORITIES = ["high", "normal", "low"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const TASK_STATES = ["pending", "doing", "review", "done", "discarded"] as const;
export type TaskState = (typeof TASK_STATES)[number];
/** Las que ya no hay que atender. */
export const CLOSED_TASK_STATES = ["done", "discarded"] as const satisfies readonly TaskState[];
/** Cómo está en GitHub el cambio que resuelve una tarea. */
export const TASK_PULL_STATES = ["open", "merged", "closed"] as const;
export type TaskPullState = (typeof TASK_PULL_STATES)[number];
/** Con su nombre: si desaparece del mapa, la tarea se sigue entendiendo. */
export interface TaskPiece {
  readonly id: string;
  readonly name: string;
}

export const projectTask = pgTable(
  "project_task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    kind: text("kind").notNull().$type<TaskKind>(),
    title: text("title").notNull(),
    // Lo que pidió el cliente, tal cual; puede estar vacío.
    detail: text("detail").notNull().default(""),
    priority: text("priority").notNull().default("normal").$type<TaskPriority>(),
    state: text("state").notNull().default("pending").$type<TaskState>(),
    pieces: jsonb("pieces").notNull().default([]).$type<readonly TaskPiece[]>(),
    // El aviso del informe del que salió, si tiene regla.
    ruleId: text("rule_id"),
    // Un miembro del workspace: lo comprueba la API, y al sacarlo se queda vacío.
    assigneeId: uuid("assignee_id").references(() => appUser.id, { onDelete: "set null" }),
    // El PR que la resuelve y su repositorio: el proyecto se puede conectar a otro. Todo o nada.
    pullRepositoryId: bigint("pull_repository_id", { mode: "number" }),
    pullNumber: integer("pull_number"),
    pullState: text("pull_state").$type<TaskPullState>(),
    pullCheckedAt: timestamp("pull_checked_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "project_task_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    // Un aviso no puede tener dos tareas sin cerrar.
    uniqueIndex("project_task_open_rule_key")
      .on(t.workspaceId, t.projectId, t.ruleId)
      .where(sql`${t.state} not in (${quoted(CLOSED_TASK_STATES)})`),
    index("project_task_project_created_idx").on(t.workspaceId, t.projectId, t.createdAt.desc()),
    index("project_task_assignee_id_idx").on(t.assigneeId),
    index("project_task_created_by_idx").on(t.createdBy),
    check("project_task_kind_valid", sql`${t.kind} in (${quoted(TASK_KINDS)})`),
    check("project_task_priority_valid", sql`${t.priority} in (${quoted(TASK_PRIORITIES)})`),
    check("project_task_state_valid", sql`${t.state} in (${quoted(TASK_STATES)})`),
    check(
      "project_task_title_length",
      sql`char_length(${t.title}) between 1 and ${sql.raw(String(TASK_TITLE_MAX))}`,
    ),
    check(
      "project_task_detail_length",
      sql`char_length(${t.detail}) <= ${sql.raw(String(TASK_DETAIL_MAX))}`,
    ),
    check(
      "project_task_pull_complete",
      sql`num_nulls(${t.pullRepositoryId}, ${t.pullNumber}, ${t.pullState}, ${t.pullCheckedAt}) in (0, 4)`,
    ),
    check("project_task_pull_ids_positive", sql`${t.pullRepositoryId} > 0 and ${t.pullNumber} > 0`),
    check("project_task_pull_state_valid", sql`${t.pullState} in (${quoted(TASK_PULL_STATES)})`),
    check("project_task_rule_only_problem", sql`${t.ruleId} is null or ${t.kind} = 'problem'`),
    check("project_task_rule_id_length", sql`char_length(${t.ruleId}) between 1 and 200`),
    check(
      "project_task_pieces_size",
      sql`jsonb_typeof(${t.pieces}) = 'array' and pg_column_size(${t.pieces}) <= 65536`,
    ),
    inWorkspace("project_task_workspace", t.workspaceId),
  ],
);

// Entregas a un cliente (ADR-065). El contenido se congela: no se actualiza nunca.
export const delivery = pgTable(
  "delivery",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    version: integer("version").notNull(),
    content: jsonb("content").notNull().$type<DeliveryContent>(),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "delivery_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    unique("delivery_project_version_key").on(t.workspaceId, t.projectId, t.version),
    index("delivery_created_by_idx").on(t.createdBy),
    check("delivery_version_positive", sql`${t.version} > 0`),
    check(
      "delivery_content_size",
      sql`jsonb_typeof(${t.content}) = 'object' and pg_column_size(${t.content}) <= 1048576`,
    ),
    inWorkspace("delivery_workspace", t.workspaceId),
  ],
);

/** El borrador del informe de revisión de un proyecto (ADR-068): uno, y sirve de base para el siguiente. */
export const reviewDraft = pgTable(
  "review_draft",
  {
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    // Sube con cada cambio: dos ventanas abiertas no se pisan.
    revision: integer("revision").notNull(),
    content: jsonb("content").notNull().$type<ReviewDraft>(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "review_draft_pk", columns: [t.workspaceId, t.projectId] }),
    foreignKey({
      name: "review_draft_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    check("review_draft_revision_positive", sql`${t.revision} > 0`),
    check(
      "review_draft_content_size",
      sql`jsonb_typeof(${t.content}) = 'object' and pg_column_size(${t.content}) <= 2097152`,
    ),
    inWorkspace("review_draft_workspace", t.workspaceId),
  ],
);

/** Un informe de revisión cerrado (ADR-068). No cambia nunca. */
export const reviewReport = pgTable(
  "review_report",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    version: integer("version").notNull(),
    content: jsonb("content").notNull().$type<ReviewReport>(),
    createdBy: uuid("created_by").references(() => appUser.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "review_report_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    unique("review_report_project_version_key").on(t.workspaceId, t.projectId, t.version),
    index("review_report_created_by_idx").on(t.createdBy),
    check("review_report_version_positive", sql`${t.version} > 0`),
    check(
      "review_report_content_size",
      sql`jsonb_typeof(${t.content}) = 'object' and pg_column_size(${t.content}) <= 4194304`,
    ),
    inWorkspace("review_report_workspace", t.workspaceId),
  ],
);

/** Los pasos del traspaso (ADR-065, C9 y C10), en orden. Las cuentas van aparte: una por servicio. */
export const HANDOVER_STEPS = ["before", "code", "keys", "access", "protection", "map"] as const;
export type HandoverStep = (typeof HANDOVER_STEPS)[number];
export const HANDOVER_STATES = ["pending", "done", "skipped"] as const;
export type HandoverState = (typeof HANDOVER_STATES)[number];
const HANDOVER_ROWS = [...HANDOVER_STEPS, "account"] as const;

/** Un paso o una cuenta que alguien ha tocado; los demás están pendientes y no tienen fila. */
export const handoverStep = pgTable(
  "handover_step",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    step: text("step").notNull().$type<(typeof HANDOVER_ROWS)[number]>(),
    // El nombre de la cuenta; vacío en los pasos.
    account: text("account").notNull().default(""),
    state: text("state").notNull().default("pending").$type<HandoverState>(),
    note: text("note").notNull().default(""),
    // Quién lo cerró y cuándo.
    closedBy: uuid("closed_by").references(() => appUser.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "handover_step_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [project.workspaceId, project.id],
    }).onDelete("cascade"),
    unique("handover_step_key").on(t.workspaceId, t.projectId, t.step, t.account),
    index("handover_step_closed_by_idx").on(t.closedBy),
    check("handover_step_step_valid", sql`${t.step} in (${quoted(HANDOVER_ROWS)})`),
    check("handover_step_state_valid", sql`${t.state} in (${quoted(HANDOVER_STATES)})`),
    check("handover_step_account_only", sql`(${t.step} = 'account') = (${t.account} <> '')`),
    check(
      "handover_step_account_length",
      sql`char_length(${t.account}) <= ${sql.raw(String(HANDOVER_ACCOUNT_MAX))}`,
    ),
    check(
      "handover_step_note_length",
      sql`char_length(${t.note}) <= ${sql.raw(String(HANDOVER_NOTE_MAX))}`,
    ),
    check("handover_step_closed_at", sql`(${t.state} = 'pending') = (${t.closedAt} is null)`),
    inWorkspace("handover_step_workspace", t.workspaceId),
  ],
);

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
    inWorkspace("api_token_workspace", t.workspaceId),
    pgPolicy("api_token_lookup", { for: "select", using: sql`${t.tokenHash} = ${scopeSecret}` }),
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
