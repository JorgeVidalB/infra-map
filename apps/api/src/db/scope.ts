import { sql } from "drizzle-orm";

import type { Db } from "./database.ts";

// Ámbito de una transacción para RLS (ADR-053). Las políticas de schema.ts comparan cada fila con
// estos valores; lo que no se fija queda vacío y no coincide con nada. Toda consulta de los
// repositorios pasa por aquí: fuera de `withScope`, la API no ve ninguna fila.
export interface Scope {
  readonly workspaceId?: string | undefined;
  readonly userId?: string | undefined;
  /** SHA-256 de un token, una sesión, una invitación, un reto o un código: deja leer solo la fila que lo tiene. */
  readonly secretHash?: string | undefined;
  /** Identificador de una llave de acceso, para encontrar a su persona. */
  readonly credentialId?: string | undefined;
  /** La cola de análisis y los repositorios conectados de todos los workspaces (ADR-056 y ADR-057). */
  readonly queue?: boolean | undefined;
}

export function withScope<T>(db: Db, scope: Scope, run: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    // `true`: el valor dura lo que la transacción, así que no pasa a otra petición por el pool.
    await tx.execute(sql`select
      set_config('app.workspace_id', ${scope.workspaceId ?? ""}, true),
      set_config('app.user_id', ${scope.userId ?? ""}, true),
      set_config('app.secret_hash', ${scope.secretHash ?? ""}, true),
      set_config('app.credential_id', ${scope.credentialId ?? ""}, true),
      set_config('app.queue', ${scope.queue === true ? "on" : ""}, true)`);
    return run(tx);
  });
}

export class RlsError extends Error {
  override name = "RlsError";
}

// Se comprueba al arrancar: con el dueño de las tablas, un superusuario o un rol con BYPASSRLS, las
// políticas no se aplican. Tampoco si a una tabla le falta RLS (migraciones sin aplicar).
export async function assertRlsApplies(db: Db): Promise<void> {
  const result = (await db.execute(sql`
    select
      (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) as bypass,
      coalesce(bool_or(pg_has_role(current_user, relowner, 'MEMBER')), false) as owner,
      coalesce(bool_and(relrowsecurity), false) as enabled
    from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`)) as unknown as {
    rows: { bypass: boolean; owner: boolean; enabled: boolean }[];
  };
  const row = result.rows[0];
  if (row === undefined || row.bypass || row.owner) {
    throw new RlsError(
      "el rol de DATABASE_URL puede saltarse RLS: usa infra_map_app (docs/guias/api.md)",
    );
  }
  if (!row.enabled) throw new RlsError("hay tablas sin RLS: aplica las migraciones (db:migrate)");
}
