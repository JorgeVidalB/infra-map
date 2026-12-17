import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import type * as schema from "./schema.ts";

// La base que reciben los repositorios: vale para `pg` (servidor) y PGlite (tests).
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

// Restricción violada en un error de Postgres (drizzle envuelve el del driver en `cause`).
export function violatedConstraint(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause !== null && typeof cause === "object" && "constraint" in cause) {
    return typeof cause.constraint === "string" ? cause.constraint : undefined;
  }
  return undefined;
}
