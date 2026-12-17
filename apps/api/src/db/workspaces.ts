import type { Db } from "./database.ts";
import { appUser, workspace } from "./schema.ts";

// Alta de un usuario y su workspace (ADR-033, B2). Solo la usa el comando `admin bootstrap`: por
// HTTP no se crean workspaces hasta que haya login (fase 7).
export async function createUserAndWorkspace(db: Db, name: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(appUser).values({}).returning({ id: appUser.id });
    const [ws] = await tx
      .insert(workspace)
      .values({ ownerId: user!.id, name })
      .returning({ id: workspace.id });
    return ws!.id;
  });
}
