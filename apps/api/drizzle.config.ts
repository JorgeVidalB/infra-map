import { defineConfig } from "drizzle-kit";

// `drizzle-kit generate` escribe el SQL de las migraciones en drizzle/ a partir del esquema. No se
// conecta a ninguna base de datos; las migraciones se aplican con `db:migrate` (ADR-032).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
});
