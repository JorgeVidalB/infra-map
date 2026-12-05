import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { validateGraph } from "@infra-map/graph-schema";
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

describe("infra-map analyze", () => {
  let dir: string;
  let repo: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "infra-map-test-"));
    repo = join(dir, "mi-repo");
    await mkdir(repo);
    await writeFile(join(repo, "README.md"), "# hola");
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("escribe un grafo válido en stdout y los mensajes en stderr", async () => {
    const { code, stdout, stderr } = await cli("analyze", repo);
    expect(code).toBe(0);
    const graph: unknown = JSON.parse(stdout);
    expect(validateGraph(graph).ok).toBe(true);
    expect(stderr).toContain("grafo: 1 nodos");
  });

  it("escribe en el archivo de -o y usa --name", async () => {
    const output = join(dir, "graph.json");
    const { code, stdout } = await cli("analyze", repo, "-o", output, "--name", "Mi App");
    expect(code).toBe(0);
    expect(stdout).toBe("");
    const graph = JSON.parse(await readFile(output, "utf8")) as { project: { name: string } };
    expect(graph.project.name).toBe("Mi App");
    expect((await cli("validate", output)).code).toBe(0);
  });

  it("avisa cuando el resultado es parcial", async () => {
    await writeFile(join(repo, "otro.md"), "");
    const { code, stderr } = await cli("analyze", repo, "--max-files", "1");
    expect(code).toBe(0);
    expect(stderr).toContain("advertencia [max-files]");
    expect(stderr).toContain("parcial");
  });

  it("sale con código 2 si la ruta no existe", async () => {
    const { code, stderr } = await cli("analyze", join(dir, "no-existe"));
    expect(code).toBe(2);
    expect(stderr).toContain("no se pudo abrir");
  });

  it("rechaza límites no válidos", async () => {
    const { code, stderr } = await cli("analyze", repo, "--timeout", "-5");
    expect(code).toBe(1);
    expect(stderr).toContain("entero positivo");
  });
});
