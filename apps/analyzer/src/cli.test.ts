import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { validateGraph } from "@infra-map/graph-schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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

/** Entorno del proceso sin las variables de Infra Map del usuario, más las del test. */
function pushEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("INFRA_MAP_")),
  );
  return { ...env, ...extra };
}

async function cliPush(env: Record<string, string>, args: string[], stdin?: string) {
  const pending = run(process.execPath, [CLI, "push", ...args], { env: pushEnv(env) });
  pending.child.stdin?.end(stdin ?? "");
  try {
    const { stdout, stderr } = await pending;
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

describe("infra-map push", () => {
  const WS = "11111111-2222-4333-8444-555555555555";
  const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
  const ANALYSIS = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
  const TOKEN = `im_${"c".repeat(43)}`;
  let server: Server;
  let env: Record<string, string>;
  let bodies: string[];
  let status: number;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        bodies.push(Buffer.concat(chunks).toString("utf8"));
        response.writeHead(status, { "content-type": "application/json" });
        response.end(
          JSON.stringify(
            status < 300
              ? { analysis: { id: ANALYSIS }, duplicate: status === 200 }
              : { error: "quota_exceeded" },
          ),
        );
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    env = {
      INFRA_MAP_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      INFRA_MAP_WORKSPACE: WS,
      INFRA_MAP_PROJECT: PROJECT,
      INFRA_MAP_TOKEN: TOKEN,
    };
  });
  afterAll(async () => {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  });
  beforeEach(() => {
    bodies = [];
    status = 201;
  });

  it("sube un archivo válido", async () => {
    const { code, stdout } = await cliPush(env, [EXAMPLE]);
    expect(code).toBe(0);
    expect(stdout).toContain(`subido: análisis ${ANALYSIS}`);
    expect(bodies).toStrictEqual([await readFile(EXAMPLE, "utf8")]);
  });

  it("lee el grafo de la entrada estándar con -", async () => {
    status = 200;
    const text = await readFile(EXAMPLE, "utf8");
    const { code, stdout } = await cliPush(env, ["-"], text);
    expect(code).toBe(0);
    expect(stdout).toContain("sin cambios");
    expect(bodies).toStrictEqual([text]);
  });

  it("sale con 1 y el código de error si la API lo rechaza", async () => {
    status = 409;
    const { code, stderr } = await cliPush(env, [EXAMPLE]);
    expect(code).toBe(1);
    expect(stderr).toContain("409 (quota_exceeded)");
  });

  it("no sube un grafo inválido", async () => {
    const { code, stderr } = await cliPush(env, ["-"], "{}");
    expect(code).toBe(2);
    expect(stderr).toContain("no se ha subido");
    expect(bodies).toHaveLength(0);
  });

  it("sale con 2 sin token y no acepta el token como opción", async () => {
    const { INFRA_MAP_TOKEN: _token, ...sinToken } = env;
    const missing = await cliPush(sinToken, [EXAMPLE]);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain("INFRA_MAP_TOKEN");
    const option = await cliPush(sinToken, [EXAMPLE, "--token", TOKEN]);
    expect(option.code).toBe(1);
    expect(option.stderr).not.toContain(TOKEN);
    expect(bodies).toHaveLength(0);
  });

  it("rechaza http fuera de localhost", async () => {
    const { code, stderr } = await cliPush({ ...env, INFRA_MAP_API: "http://api.example.com" }, [
      EXAMPLE,
    ]);
    expect(code).toBe(2);
    expect(stderr).toContain("https");
  });

  it("las opciones tienen prioridad sobre el entorno", async () => {
    const { code, stderr } = await cliPush(env, [EXAMPLE, "--project", "no-es-uuid"]);
    expect(code).toBe(2);
    expect(stderr).toContain("--project");
  });
});
