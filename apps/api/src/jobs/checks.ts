import { saveChecks } from "../db/checks.ts";
import type { Db } from "../db/database.ts";
import type { WatchedRepository } from "../db/jobs.ts";
import type { ChecksReader } from "../github/checks.ts";

/** Lee en GitHub las comprobaciones de un repositorio y guarda el resultado (ADR-059). */
export async function updateChecks(
  db: Db,
  reader: ChecksReader,
  repo: WatchedRepository,
): Promise<void> {
  await saveChecks(db, repo, await reader.read(repo));
}
