import process from "node:process";

import { migrate } from "drizzle-orm/node-postgres/migrator";

import { ConfigError, loadDatabaseUrl } from "./config.ts";
import { createDatabase } from "./db/client.ts";
import { MIGRATIONS_DIR } from "./paths.ts";

// `db:migrate` (ADR-032, A11): aplica las migraciones pendientes. Es un comando aparte que se
// ejecuta antes de desplegar; la API nunca migra al arrancar.

async function main(): Promise<void> {
  const { db, close } = createDatabase(loadDatabaseUrl(process.env));
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  } finally {
    await close();
  }
  console.log("infra-map api: migraciones aplicadas");
}

main().catch((error: unknown) => {
  // Los errores de pg pueden citar la cadena de conexión o el SQL: solo se muestra el código.
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  const detail =
    error instanceof ConfigError
      ? error.message
      : /^[A-Z0-9_]{1,40}$/.test(code)
        ? `no se pudieron aplicar las migraciones (${code})`
        : "no se pudieron aplicar las migraciones";
  console.error(`infra-map api: ${detail}`);
  process.exit(1);
});
