import { afterEach, describe, expect, it, vi } from "vitest";

import { GoogleError } from "../google/access-token.ts";
import { cloudLauncher } from "./cloud-launcher.ts";

const JOB = "projects/proyecto-dev/locations/europe-west3/jobs/infra-map-analyze";
const LAUNCHED = { jobId: "trabajo", secret: "clave-que-no-sale" };
const never = () => new AbortController().signal;

/** El servidor de metadatos y Cloud Run. */
function fakeGoogle(run: () => Response = () => Response.json({ name: "operacion" })) {
  return vi.fn<typeof fetch>(async (url) =>
    String(url).startsWith("http://metadata.google.internal/")
      ? Response.json({ access_token: "acceso", expires_in: 3600 })
      : run(),
  );
}

afterEach(() => vi.useRealTimers());

describe("lanzar un análisis en Cloud Run", () => {
  it("pide arrancar el contenedor solo con el id del trabajo", async () => {
    const google = fakeGoogle();
    const end = await cloudLauncher({ job: JOB, fetch: google }).run(LAUNCHED, never());
    expect(end).toBe("launched");
    const [metadata, run] = google.mock.calls;
    expect(new Headers(metadata?.[1]?.headers).get("metadata-flavor")).toBe("Google");
    expect(run?.[0]).toBe(`https://run.googleapis.com/v2/${JOB}:run`);
    expect(new Headers(run?.[1]?.headers).get("authorization")).toBe("Bearer acceso");
    expect(JSON.parse(String(run?.[1]?.body))).toStrictEqual({
      overrides: { containerOverrides: [{ env: [{ name: "JOB_ID", value: "trabajo" }] }] },
    });
    expect(JSON.stringify(google.mock.calls)).not.toContain(LAUNCHED.secret);
  });

  it("reutiliza el permiso hasta que está por caducar", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const google = fakeGoogle();
    const launcher = cloudLauncher({ job: JOB, fetch: google });
    await launcher.run(LAUNCHED, never());
    await launcher.run(LAUNCHED, never());
    expect(google).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(3_550_000);
    await launcher.run(LAUNCHED, never());
    expect(google).toHaveBeenCalledTimes(5);
  });

  it("si Google lo rechaza, falla sin citar su respuesta", async () => {
    const google = fakeGoogle(() => new Response("detalle interno", { status: 403 }));
    const run = cloudLauncher({ job: JOB, fetch: google }).run(LAUNCHED, never());
    await expect(run).rejects.toThrow(GoogleError);
    await expect(run).rejects.not.toThrow("detalle");
  });
});
