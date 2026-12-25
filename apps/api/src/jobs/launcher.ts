import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

import { JOB_KILL_MS } from "../domain/limits.ts";

// Lanza el proceso de cada análisis (ADR-050, Q8). El de la nube está en `cloud-launcher.ts`.

export interface LaunchedJob {
  readonly jobId: string;
  readonly secret: string;
}

/** `launched`: corre en otra máquina y contará él mismo cómo acaba. */
export type JobEnd = "exited" | "killed" | "launched";

export interface JobLauncher {
  /**
   * Corre un trabajo. En esta máquina, termina cuando su proceso ha acabado y no queda nada del código
   * en el disco; en la nube, en cuanto está pedido.
   */
  readonly run: (job: LaunchedJob, signal: AbortSignal) => Promise<JobEnd>;
}

export interface LocalLauncherOptions {
  /** `main.mjs` del analizador, ya construido (`apps/analyzer/dist/worker/`). */
  readonly workerPath: string;
  /** Origen de la API para el proceso: la propia máquina. */
  readonly apiUrl: string;
  readonly killAfterMs?: number | undefined;
}

/**
 * Un proceso de Node por análisis, en esta máquina. No hereda el entorno, que lleva los secretos de la
 * API, y el modelo de permisos de Node solo le deja leer su propio programa y su carpeta temporal: ni
 * la clave de la app ni otros archivos de quien lo ejecuta. No puede lanzar otros procesos.
 */
export function localLauncher({
  workerPath,
  apiUrl,
  killAfterMs = JOB_KILL_MS,
}: LocalLauncherOptions): JobLauncher {
  return {
    run: async ({ jobId, secret }, signal) => {
      // `realpath`: en macOS la carpeta temporal cuelga de un enlace, y los permisos miran la real.
      const dir = await mkdtemp(path.join(await realpath(tmpdir()), "infra-map-job-"));
      try {
        const worker = await realpath(workerPath);
        const packageDir = path.resolve(path.dirname(worker), "../..");
        const readable = [packageDir, path.resolve(packageDir, "../../node_modules"), dir];
        const child = spawn(
          process.execPath,
          [
            "--permission",
            ...readable.map((folder) => `--allow-fs-read=${folder}`),
            `--allow-fs-write=${dir}`,
            worker,
          ],
          // `env` vacío, y sin sus mensajes: podrían citar algo del repositorio.
          { cwd: dir, env: {}, stdio: ["pipe", "ignore", "ignore"] },
        );
        return await finish(child, JSON.stringify({ api: apiUrl, jobId, secret, dir }), {
          signal: AbortSignal.any([signal, AbortSignal.timeout(killAfterMs)]),
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}

function finish(
  child: ChildProcess,
  input: string,
  { signal }: { signal: AbortSignal },
): Promise<JobEnd> {
  return new Promise((resolve, reject) => {
    // SIGKILL: el análisis puede tener el hilo ocupado y no atender otra señal.
    const kill = () => child.kill("SIGKILL");
    signal.addEventListener("abort", kill, { once: true });
    if (signal.aborted) kill();
    child.once("error", (error) => {
      signal.removeEventListener("abort", kill);
      reject(error);
    });
    child.once("close", () => {
      signal.removeEventListener("abort", kill);
      resolve(signal.aborted ? "killed" : "exited");
    });
    // Si el proceso muere antes de leerlo, ya lo dice `close`.
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}
