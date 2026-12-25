import { sha256Hex } from "../auth/secret.ts";
import type { Db } from "../db/database.ts";
import { failJob } from "../db/jobs.ts";
import type { JobEnd, JobLauncher, LaunchedJob } from "./launcher.ts";

export interface RunJobOptions {
  readonly db: Db;
  readonly launcher: JobLauncher;
  /** Para el registro: un fallo de la base o al lanzar un proceso. */
  readonly onError: (error: unknown) => void;
  readonly signal: AbortSignal;
}

/** Lanza un trabajo ya repartido y, si acaba sin decir cómo, apunta que falló. No falla. */
export async function runJob(
  { db, launcher, onError, signal }: RunJobOptions,
  job: LaunchedJob,
): Promise<void> {
  let end: JobEnd = "exited";
  try {
    end = await launcher.run(job, signal);
  } catch (error) {
    onError(error);
  }
  if (end === "launched") return;
  // Lo normal es que el proceso ya haya contado cómo acabó, y esto no cambie nada.
  const timedOut = end === "killed" && !signal.aborted;
  const key = { jobId: job.jobId, secretHash: sha256Hex(job.secret) };
  try {
    await failJob(db, key, timedOut ? "timeout" : "internal", { retry: !timedOut });
  } catch (error) {
    // Lo recogerá el repaso cuando venza su plazo.
    onError(error);
  }
}
