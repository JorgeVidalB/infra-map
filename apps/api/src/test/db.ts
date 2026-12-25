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

//
// `db` es la conexión de la API: el rol `infra_map_app`, sujeto a RLS como en producción (ADR-053).
// `asOwner` ejecuta algo como dueño del esquema, para preparar o mirar datos sin RLS.

export interface TestDatabase {
  readonly db: Db;
  readonly asOwner: <T>(run: (owner: Db) => Promise<T>) => Promise<T>;
  readonly close: () => Promise<void>;
}

/** Con "owner", `db` es la del dueño: para los tests de las restricciones del esquema. */
type Role = "app" | "owner";

// En Postgres real el rol es del clúster y puede venir de otro archivo de tests.
const CREATE_APP_ROLE = sql`
  do $$ begin
    create role infra_map_app nologin;
  exception when duplicate_object then null;
  end $$`;

async function realPostgres(url: string, as: Role): Promise<TestDatabase> {
  const ownerPool = new Pool({ connectionString: url, max: 4 });
  const owner = drizzlePg(ownerPool, { schema });
  await owner.execute(sql`drop schema if exists drizzle cascade`);
  await owner.execute(sql`drop schema public cascade`);
  await owner.execute(sql`create schema public`);
  await owner.execute(CREATE_APP_ROLE);
  await migratePg(owner, { migrationsFolder: MIGRATIONS_DIR });
  const appPool = new Pool({ connectionString: url, max: 4, options: "-c role=infra_map_app" });
  return {
    db: as === "owner" ? owner : drizzlePg(appPool, { schema }),
    asOwner: (run) => run(owner),
    close: async () => {
      await appPool.end();
      await ownerPool.end();
    },
  };
}

// PGlite tiene una sola conexión: se cambia de rol en ella.
async function pglite(as: Role): Promise<TestDatabase> {
  const client = new PGlite();
  const db = drizzleLite(client, { schema });
  await db.execute(CREATE_APP_ROLE);
  await migrateLite(db, { migrationsFolder: MIGRATIONS_DIR });
  if (as === "owner") return { db, asOwner: (run) => run(db), close: () => client.close() };
  await db.execute(sql`set role infra_map_app`);
  return {
    db,
    asOwner: async (run) => {
      await db.execute(sql`reset role`);
      try {
        return await run(db);
      } finally {
        await db.execute(sql`set role infra_map_app`);
      }
    },
    close: () => client.close(),
  };
}

export function testDatabase({ as = "app" }: { as?: Role } = {}): Promise<TestDatabase> {
  const url = process.env["TEST_DATABASE_URL"];
  return url === undefined || url === "" ? pglite(as) : realPostgres(url, as);
}
