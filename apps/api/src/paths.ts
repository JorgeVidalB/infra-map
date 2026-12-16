import { fileURLToPath } from "node:url";

// Carpeta de las migraciones SQL generadas por drizzle-kit. Este módulo vive en src/ y, empaquetado,
// en dist/: en los dos casos la carpeta está un nivel por encima.
export const MIGRATIONS_DIR = fileURLToPath(new URL("../drizzle/", import.meta.url));
