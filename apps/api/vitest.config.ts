import process from "node:process";

import { defineConfig } from "vitest/config";

// Con Postgres real (TEST_DATABASE_URL) todos los archivos comparten la base: van en serie.
export default defineConfig({
  test: {
    fileParallelism: !process.env["TEST_DATABASE_URL"],
  },
});
