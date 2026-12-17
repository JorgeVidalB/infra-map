import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MIGRATIONS_DIR } from "../paths.ts";
import * as schema from "./schema.ts";

// Postgres en WASM (PGlite): aplica las migraciones reales y comprueba las restricciones del
// modelo (ADR-032, A12). Las consultas de la 6.2 se probarán contra Postgres en la CI.

type Db = PgliteDatabase<typeof schema>;

const SHA = "a".repeat(64);

let client: PGlite;
let db: Db;

async function newTenant(name: string): Promise<{ workspaceId: string; projectId: string }> {
  const [user] = await db.insert(schema.appUser).values({}).returning();
  const [ws] = await db.insert(schema.workspace).values({ ownerId: user!.id, name }).returning();
  const [proj] = await db
    .insert(schema.project)
    .values({ workspaceId: ws!.id, name: "Nova Store" })
    .returning();
  return { workspaceId: ws!.id, projectId: proj!.id };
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

// Postgres informa del motivo en `cause` (el error de drizzle envuelve al del driver).
async function constraintOf(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause !== null && typeof cause === "object" && "constraint" in cause) {
      return String(cause.constraint);
    }
    return "sin restricción";
  }
  return "sin error";
}

beforeAll(async () => {
  client = new PGlite();
  db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
});

afterAll(async () => {
  await client.close();
});

describe("migraciones", () => {
  it("crean las cinco tablas", async () => {
    const result = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`,
    );
    expect(result.rows.map((row) => row.table_name)).toStrictEqual([
      "analysis_run",
      "app_user",
      "project",
      "repository",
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

  it("no se puede borrar un usuario que es dueño de un workspace", async () => {
    const [user] = await db.insert(schema.appUser).values({}).returning();
    await db.insert(schema.workspace).values({ ownerId: user!.id, name: "C" });
    const remove = db.delete(schema.appUser).where(eq(schema.appUser.id, user!.id));
    expect(await constraintOf(remove)).toBe("workspace_owner_id_app_user_id_fk");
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
