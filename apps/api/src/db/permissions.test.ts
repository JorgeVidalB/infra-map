import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { testDatabase, type TestDatabase } from "../test/db.ts";

// Rol de la API (ADR-035, E6): lee y escribe datos, pero no cambia el esquema. La migración
// 0002 le da los permisos si existe; aquí se crea antes de migrar.
let database: TestDatabase;

function createAppRole(db: TestDatabase["db"]) {
  // En Postgres real el rol es del clúster y puede venir de otro archivo de tests.
  return db.execute(sql`
    do $$ begin
      create role infra_map_app nologin;
    exception when duplicate_object then null;
    end $$`);
}

async function privilege(query: ReturnType<typeof sql>): Promise<unknown> {
  // node-postgres y PGlite devuelven `{ rows }`.
  const result = (await database.db.execute(query)) as unknown as { rows: { ok: unknown }[] };
  const { rows } = result;
  return rows[0]?.ok;
}

beforeAll(async () => {
  database = await testDatabase({ beforeMigrate: createAppRole });
});

afterAll(async () => {
  await database.close();
});

describe("permisos de infra_map_app (migración 0002)", () => {
  it.each(["app_user", "workspace", "project", "repository", "analysis_run", "api_token"])(
    "lee y escribe en %s",
    async (table) => {
      const name = `public.${table}`;
      expect(
        await privilege(
          sql`select has_table_privilege('infra_map_app', ${name}, 'SELECT, INSERT, UPDATE, DELETE') as ok`,
        ),
      ).toBe(true);
    },
  );

  it("no puede crear tablas ni borrar las existentes", async () => {
    expect(
      await privilege(sql`select has_schema_privilege('infra_map_app', 'public', 'CREATE') as ok`),
    ).toBe(false);
    expect(
      await privilege(
        sql`select pg_get_userbyid(relowner) <> 'infra_map_app' as ok from pg_class where relname = 'project'`,
      ),
    ).toBe(true);
  });

  it("tampoco puede cambiar las migraciones aplicadas", async () => {
    expect(
      await privilege(sql`select has_schema_privilege('infra_map_app', 'drizzle', 'USAGE') as ok`),
    ).toBe(false);
  });
});
