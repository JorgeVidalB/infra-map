import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { testDatabase, type TestDatabase } from "../test/db.ts";
import type { Db } from "./database.ts";
import { violatedConstraint } from "./database.ts";
import * as schema from "./schema.ts";

// Aplica las migraciones reales y comprueba las restricciones del modelo (ADR-032, A12): con
// PGlite en local y con Postgres en el job `api-postgres` de la CI (ADR-033, B10).

const SHA = "a".repeat(64);

let database: TestDatabase;
let db: Db;

async function newTenant(name: string): Promise<{ workspaceId: string; projectId: string }> {
  const [ws] = await db.insert(schema.workspace).values({ name }).returning();
  const [proj] = await db
    .insert(schema.project)
    .values({ workspaceId: ws!.id, name: "Nova Store" })
    .returning();
  return { workspaceId: ws!.id, projectId: proj!.id };
}

async function newUser(email = "ana@example.com"): Promise<string> {
  const [user] = await db.insert(schema.appUser).values({ email }).returning();
  return user!.id;
}

function passkeyRow(credentialId: string) {
  return {
    name: "Llave",
    credentialId,
    publicKey: "clave",
    counter: 0,
    transports: [],
    backedUp: false,
  };
}

function run(
  workspaceId: string,
  projectId: string,
  extra: Partial<typeof schema.analysisRun.$inferInsert> = {},
) {
  return db.insert(schema.analysisRun).values({
    workspaceId,
    projectId,
    schemaVersion: "0.4.0",
    graph: { schemaVersion: "0.4.0" },
    sizeBytes: 26,
    sha256: SHA,
    ...extra,
  });
}

async function constraintOf(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return violatedConstraint(error) ?? "sin restricción";
  }
  return "sin error";
}

beforeAll(async () => {
  database = await testDatabase({ as: "owner" });
  db = database.db;
});

afterAll(async () => {
  await database.close();
});

describe("migraciones", () => {
  it("crean todas las tablas", async () => {
    const result = (await db.execute(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    )) as unknown as { rows: { table_name: string }[] };
    expect(result.rows.map((row) => row.table_name)).toStrictEqual([
      "alert_fix",
      "analysis_job",
      "analysis_run",
      "api_token",
      "app_user",
      "delivery",
      "github_offer",
      "github_repository",
      "handover_step",
      "invitation",
      "map_proposal",
      "membership",
      "passkey",
      "passkey_challenge",
      "piece_proposal",
      "project",
      "project_task",
      "recovery_code",
      "repository",
      "repository_checks",
      "review_draft",
      "review_report",
      "user_session",
      "workspace",
    ]);
  });
});

describe("aislamiento entre workspaces", () => {
  it("un análisis no puede colgar de un proyecto de otro workspace", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    expect(await constraintOf(run(a.workspaceId, b.projectId))).toBe("analysis_run_project_fk");
  });

  it("un repositorio no puede colgar de un proyecto de otro workspace", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    const insert = db
      .insert(schema.repository)
      .values({ workspaceId: a.workspaceId, projectId: b.projectId, name: "nova-web" });
    expect(await constraintOf(insert)).toBe("repository_project_fk");
  });

  it("borrar un workspace borra sus proyectos, repositorios y análisis", async () => {
    const a = await newTenant("A");
    await run(a.workspaceId, a.projectId);
    await db
      .insert(schema.repository)
      .values({ workspaceId: a.workspaceId, projectId: a.projectId, name: "nova-web" });
    await db.delete(schema.workspace).where(eq(schema.workspace.id, a.workspaceId));
    const left = await db
      .select()
      .from(schema.analysisRun)
      .where(eq(schema.analysisRun.workspaceId, a.workspaceId));
    const repos = await db
      .select()
      .from(schema.repository)
      .where(eq(schema.repository.workspaceId, a.workspaceId));
    expect([left.length, repos.length]).toStrictEqual([0, 0]);
  });

  it("no se puede borrar a una persona que es miembro de un workspace", async () => {
    const { workspaceId } = await newTenant("C");
    const userId = await newUser();
    await db.insert(schema.membership).values({ workspaceId, userId, role: "owner" });
    const remove = db.delete(schema.appUser).where(eq(schema.appUser.id, userId));
    expect(await constraintOf(remove)).toBe("membership_user_id_app_user_id_fk");
  });
});

describe("restricciones", () => {
  it("guarda un análisis válido con id generado", async () => {
    const a = await newTenant("A");
    const [row] = await run(a.workspaceId, a.projectId).returning();
    expect(row!.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it.each([
    ["sha256 no hexadecimal", { sha256: "Z".repeat(64) }, "analysis_run_sha256_format"],
    [
      "versión con texto libre",
      { schemaVersion: "0.4.0; drop" },
      "analysis_run_schema_version_format",
    ],
    ["tamaño 0", { sizeBytes: 0 }, "analysis_run_size_bytes_range"],
    [
      "tamaño por encima de 50 MiB",
      { sizeBytes: schema.GRAPH_MAX_BYTES + 1 },
      "analysis_run_size_bytes_range",
    ],
    ["grafo que no es un objeto", { graph: [1, 2] }, "analysis_run_graph_object"],
  ])("rechaza un análisis con %s", async (_label, extra, constraint) => {
    const a = await newTenant("A");
    expect(await constraintOf(run(a.workspaceId, a.projectId, extra))).toBe(constraint);
  });

  it.each(["", "x".repeat(101)])("rechaza un nombre de proyecto de longitud %#", async (name) => {
    const a = await newTenant("A");
    const insert = db.insert(schema.project).values({ workspaceId: a.workspaceId, name });
    expect(await constraintOf(insert)).toBe("project_name_length");
  });

  it("no repite el nombre de un proyecto en el mismo workspace", async () => {
    const a = await newTenant("A");
    const insert = db
      .insert(schema.project)
      .values({ workspaceId: a.workspaceId, name: "Nova Store" });
    expect(await constraintOf(insert)).toBe("project_workspace_id_name_key");
  });
});

describe("personas", () => {
  it.each(["Ana@example.com", "sin-arroba", "a b@example.com", `${"a".repeat(250)}@b.co`])(
    "rechaza el correo %#",
    async (email) => {
      const insert = db.insert(schema.appUser).values({ email });
      expect(await constraintOf(insert)).toBe("app_user_email_format");
    },
  );

  it("dos personas pueden tener el mismo correo, pero no la misma llave", async () => {
    const [a, b] = [await newUser(), await newUser()];
    const key = passkeyRow("llave_1");
    await db.insert(schema.passkey).values({ ...key, userId: a });
    const again = db.insert(schema.passkey).values({ ...key, userId: b });
    expect(await constraintOf(again)).toBe("passkey_credential_id_key");
  });

  it("rechaza un rol desconocido", async () => {
    const { workspaceId } = await newTenant("A");
    const insert = db
      .insert(schema.membership)
      .values({ workspaceId, userId: await newUser(), role: "admin" as schema.Role });
    expect(await constraintOf(insert)).toBe("membership_role_valid");
  });

  it("borrar a una persona borra sus sesiones, llaves y códigos", async () => {
    const userId = await newUser();
    await db.insert(schema.passkey).values({ ...passkeyRow("llave_borrar"), userId });
    await db.insert(schema.recoveryCode).values({ userId, codeHash: "d".repeat(64) });
    await db.insert(schema.userSession).values({
      userId,
      sessionHash: "c".repeat(64),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await db.delete(schema.appUser).where(eq(schema.appUser.id, userId));
    const sessions = await db
      .select()
      .from(schema.userSession)
      .where(eq(schema.userSession.userId, userId));
    const keys = await db.select().from(schema.passkey).where(eq(schema.passkey.userId, userId));
    const codes = await db
      .select()
      .from(schema.recoveryCode)
      .where(eq(schema.recoveryCode.userId, userId));
    expect([sessions.length, keys.length, codes.length]).toStrictEqual([0, 0, 0]);
  });
});

describe("tokens", () => {
  it.each([
    ["hash que no es SHA-256", { tokenHash: "x" }, "api_token_token_hash_format"],
    ["sin permisos", { scopes: [] }, "api_token_scopes_valid"],
    ["permiso desconocido", { scopes: ["admin"] }, "api_token_scopes_valid"],
    [
      "caducidad anterior al alta",
      { expiresAt: new Date("2000-01-01T00:00:00Z") },
      "api_token_expires_after_created",
    ],
  ])("rechaza un token con %s", async (_label, extra, constraint) => {
    const a = await newTenant("A");
    const insert = db.insert(schema.apiToken).values({
      workspaceId: a.workspaceId,
      name: "ci",
      tokenHash: "b".repeat(64),
      scopes: ["read"],
      expiresAt: new Date(Date.now() + 86_400_000),
      ...(extra as object),
    });
    expect(await constraintOf(insert)).toBe(constraint);
  });

  it("admite nombres de repositorio de hasta 200 caracteres (como analysis.sources)", async () => {
    const a = await newTenant("A");
    const ok = db
      .insert(schema.repository)
      .values({ workspaceId: a.workspaceId, projectId: a.projectId, name: "r".repeat(200) });
    const long = db
      .insert(schema.repository)
      .values({ workspaceId: a.workspaceId, projectId: a.projectId, name: "r".repeat(201) });
    expect([await constraintOf(ok), await constraintOf(long)]).toStrictEqual([
      "sin error",
      "repository_name_length",
    ]);
  });
});
