import process from "node:process";

import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";

import type { Db } from "../db/database.ts";
import * as schema from "../db/schema.ts";
import { MIGRATIONS_DIR } from "../paths.ts";

// Base para los tests (ADR-032, A12, y ADR-033, B10): PGlite por defecto; Postgres real si hay
// `TEST_DATABASE_URL` (job `api-postgres` de la CI). Con Postgres real los archivos corren en serie
// (vitest.config.ts) y cada uno empieza con la base vacía.

export interface TestDatabase {
  readonly db: Db;
  readonly close: () => Promise<void>;
}

export interface TestDatabaseOptions {
  /** SQL antes de migrar (por ejemplo, crear el rol de la API para probar sus permisos). */
  readonly beforeMigrate?: ((db: Db) => Promise<unknown>) | undefined;
}

export async function testDatabase({
  beforeMigrate,
}: TestDatabaseOptions = {}): Promise<TestDatabase> {
  const url = process.env["TEST_DATABASE_URL"];
  if (url !== undefined && url !== "") {
    const pool = new Pool({ connectionString: url, max: 4 });
    const db = drizzlePg(pool, { schema });
    await db.execute(sql`drop schema if exists drizzle cascade`);
    await db.execute(sql`drop schema public cascade`);
    await db.execute(sql`create schema public`);
    await beforeMigrate?.(db);
    await migratePg(db, { migrationsFolder: MIGRATIONS_DIR });
    return { db, close: () => pool.end() };
  }
  const client = new PGlite();
  const db = drizzleLite(client, { schema });
  await beforeMigrate?.(db);
  await migrateLite(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db, close: () => client.close() };
}
