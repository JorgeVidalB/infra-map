import process from "node:process";

import { defineConfig } from "vitest/config";

// Con Postgres real (TEST_DATABASE_URL) todos los archivos comparten la base: van en serie.
// Arrancar PGlite y aplicar las migraciones en un `beforeAll` puede pasar de los 10 s por defecto
// cuando la CI corre a la vez los tests de otros paquetes: el plazo de los hooks sube a 30 s.
export default defineConfig({
  test: {
    fileParallelism: !process.env["TEST_DATABASE_URL"],
    hookTimeout: 30_000,
  },
});
