import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const run = promisify(execFile);
const CLI = fileURLToPath(new URL("./cli.ts", import.meta.url));
const EXAMPLE = fileURLToPath(
  import.meta.resolve("@infra-map/graph-schema/examples/nova-store.graph.json"),
);

async function cli(...args: string[]) {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args]);
    return { code: 0, stdout, stderr };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}

describe("infra-map validate", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "infra-map-test-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("acepta el ejemplo Nova Store", async () => {
    const { code, stdout } = await cli("validate", EXAMPLE);
    expect(code).toBe(0);
    expect(stdout).toContain("válido: 37 nodos");
  });

  it("sale con código 1 y lista errores si el grafo es inválido", async () => {
    const file = join(dir, "malo.json");
    await writeFile(file, JSON.stringify({ schemaVersion: "0.1.0" }));
    const { code, stderr } = await cli("validate", file);
    expect(code).toBe(1);
    expect(stderr).toContain("error");
  });

  it("sale con código 2 si el archivo no existe", async () => {
    const { code, stderr } = await cli("validate", join(dir, "no-existe.json"));
    expect(code).toBe(2);
    expect(stderr).toContain("no se pudo leer");
  });
});
