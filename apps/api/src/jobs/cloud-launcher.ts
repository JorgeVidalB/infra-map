import { type AccessToken, googleRequest, metadataAccessToken } from "../google/access-token.ts";
import type { JobLauncher } from "./launcher.ts";

// Un contenedor de Cloud Run por análisis (ADR-050, Q2; ADR-058, P3). Aquí solo se pide que arranque:
// cómo acaba lo cuenta el propio análisis a la API, y si no lo cuenta, vence su plazo.

const RUN_API = "https://run.googleapis.com/v2";

export interface CloudLauncherOptions {
  /** `projects/<proyecto>/locations/<región>/jobs/<nombre>`. */
  readonly job: string;
  readonly accessToken?: AccessToken | undefined;
  readonly fetch?: typeof fetch | undefined;
}

export function cloudLauncher({
  job,
  fetch: fetchImpl = fetch,
  accessToken = metadataAccessToken(fetchImpl),
}: CloudLauncherOptions): JobLauncher {
  return {
    run: async ({ jobId }) => {
      const token = await accessToken();
      await googleRequest(fetchImpl, `${RUN_API}/${job}:run`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        // Solo el id: lo que va aquí se ve en la consola (ADR-050, Q5). Su clave la pide él.
        body: JSON.stringify({
          overrides: { containerOverrides: [{ env: [{ name: "JOB_ID", value: jobId }] }] },
        }),
      });
      return "launched";
    },
  };
}
