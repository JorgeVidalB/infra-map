import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localLauncher } from "./launcher.ts";

// El proceso local (ADR-056, J5 y J9), con un programa de prueba en lugar del analizador. Cuenta lo
// que ve en un archivo de su carpeta, que el test lee antes de que se borre.

const JOB = { jobId: "trabajo", secret: "clave-del-trabajo" };
const never = () => new AbortController().signal;

let base: string;
let workerPath: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), "infra-map-launcher-")));
  vi.stubEnv("TMPDIR", path.join(base, "tmp"));
  await mkdir(path.join(base, "tmp"));
  const dist = path.join(base, "apps/analyzer/dist/worker");
  await mkdir(dist, { recursive: true });
  workerPath = path.join(dist, "main.mjs");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(base, { recursive: true, force: true });
});

const leftovers = () => readdir(path.join(base, "tmp"));

/** Corre `body` y devuelve lo que guardó con `report`. */
async function runWorker(body: string): Promise<unknown> {
  await writeFile(
    workerPath,
    `import fs from "node:fs"; import { spawnSync } from "node:child_process";
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    const attempt = (run) => { try { run(); return "pudo"; } catch (error) { return error.code; } };
    const report = (value) => fs.writeFileSync(input.dir + "/informe.json", JSON.stringify(value));
    ${body}
    setInterval(() => {}, 1000);`,
  );
  const closing = new AbortController();
  const running = localLauncher({ workerPath, apiUrl: "http://127.0.0.1:1" }).run(
    JOB,
    closing.signal,
  );
  try {
    return await vi.waitFor(
      async () => {
        const [dir] = await leftovers();
        const report = await readFile(path.join(base, "tmp", dir ?? "", "informe.json"), "utf8");
        return JSON.parse(report) as unknown;
      },
      { timeout: 10_000 },
    );
  } finally {
    closing.abort();
    await running;
  }
}

describe("localLauncher", () => {
  it("la clave llega por la entrada, no por los argumentos ni el entorno", async () => {
    vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "secreto-de-la-api");
    const seen = await runWorker(
      `report({ input: { ...input, dir: "" }, args: process.argv.join(" "), env: process.env });`,
    );
    expect(seen).toMatchObject({ input: { ...JOB, api: "http://127.0.0.1:1", dir: "" } });
    const { args, env } = seen as { args: string; env: Record<string, string> };
    expect(args).not.toContain(JOB.secret);
    expect(JSON.stringify(env)).not.toContain("secreto-de-la-api");
    expect(env).not.toHaveProperty("PATH");
  });

  it("solo lee su programa y su carpeta, y no lanza otros procesos", async () => {
    const key = path.join(base, "clave.pem");
    await writeFile(key, "privada");
    const seen = await runWorker(`report({
      own: attempt(() => fs.writeFileSync(input.dir + "/a", "x")),
      key: attempt(() => fs.readFileSync(${JSON.stringify(key)})),
      outside: attempt(() => fs.writeFileSync(${JSON.stringify(path.join(base, "fuera"))}, "x")),
      program: attempt(() => fs.writeFileSync(${JSON.stringify(workerPath)}, "x")),
      spawn: attempt(() => { const { error } = spawnSync(process.execPath, ["-v"]); if (error) throw error; }),
    });`);
    expect(seen).toStrictEqual({
      own: "pudo",
      key: "ERR_ACCESS_DENIED",
      outside: "ERR_ACCESS_DENIED",
      program: "ERR_ACCESS_DENIED",
      spawn: "ERR_ACCESS_DENIED",
    });
  });

  it("borra la carpeta al acabar, aunque falle", async () => {
    await writeFile(workerPath, "process.exit(1);");
    const launcher = localLauncher({ workerPath, apiUrl: "http://127.0.0.1:1" });
    expect(await launcher.run(JOB, never())).toBe("exited");
    expect(await leftovers()).toStrictEqual([]);
  });

  it("mata al que no termina a tiempo, aunque tenga el hilo ocupado", async () => {
    await writeFile(workerPath, "while (true) {}");
    const launcher = localLauncher({ workerPath, apiUrl: "http://127.0.0.1:1", killAfterMs: 500 });
    expect(await launcher.run(JOB, never())).toBe("killed");
    expect(await leftovers()).toStrictEqual([]);
  });

  it("sin el programa, falla y no deja nada", async () => {
    const launcher = localLauncher({ workerPath, apiUrl: "http://127.0.0.1:1" });
    await expect(launcher.run(JOB, never())).rejects.toThrow("ENOENT");
    expect(await leftovers()).toStrictEqual([]);
  });
});

it("la versión de Node admite el modelo de permisos", () => {
  expect(process.allowedNodeEnvironmentFlags.has("--permission")).toBe(true);
});
