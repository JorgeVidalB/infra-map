import { randomUUID } from "node:crypto";

import type { Db } from "./database.ts";
import { workspace } from "./schema.ts";
import { withScope } from "./scope.ts";

// Alta de un workspace, todavía sin miembros. Solo la usa el comando `admin bootstrap`. El id se
// genera aquí porque RLS solo deja crear el workspace del ámbito en curso.
export async function createWorkspace(db: Db, name: string): Promise<string> {
  const id = randomUUID();
  await withScope(db, { workspaceId: id }, (tx) => tx.insert(workspace).values({ id, name }));
  return id;
}
