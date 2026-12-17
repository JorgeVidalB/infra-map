#!/usr/bin/env node
/**
 * CLI `infra-map` (ADR-003). Solo traduce argumentos a llamadas al core y escribe en consola.
 */
import { open, writeFile } from "node:fs/promises";
import { DEFAULT_MAX_BYTES, parseGraphJson } from "@infra-map/graph-schema";
import { Command, InvalidArgumentError } from "commander";
import {
  analyze,
  coverageSummary,
  describeValidation,
  getVersionInfo,
  MAX_PUSH_TIMEOUT_SECONDS,
  PushConfigError,
  pushGraph,
  RepoAccessError,
  resolvePushTarget,
  type Limits,
  type PushResult,
  type PushTarget,
} from "./core/index.ts";

const { analyzer, schema } = getVersionInfo();

const program = new Command()
  .name("infra-map")
  .description("Analiza un repositorio y genera un mapa de su infraestructura (graph.json).")
  .version(`${analyzer} (graph-schema ${schema})`, "-v, --version", "muestra la versión");

program
  .command("validate")
  .description("valida un graph.json contra el contrato")
  .argument("<archivo>", "ruta al graph.json")
  .action(async (file: string) => {
    const text = await readGraphText(file);
    if (text === undefined) return;
    const result = parseGraphJson(text);
    for (const line of describeValidation(result)) {
      (result.ok ? console.log : console.error)(line);
    }
    process.exitCode = result.ok ? 0 : 1;
  });

interface AnalyzeCliOptions {
  output?: string;
  name?: string;
  timeout?: number;
  maxFiles?: number;
  maxFileSize?: number;
}

program
  .command("analyze")
  .description(
    "analiza un repositorio (solo lee archivos, nunca ejecuta su código) y genera graph.json",
  )
  .argument("<ruta>", "carpeta del repositorio")
  .option(
    "-o, --output <archivo>",
    "escribe el grafo en un archivo (por defecto, la salida estándar)",
  )
  .option("--name <nombre>", "nombre del proyecto (por defecto, el de la carpeta)")
  .option("--timeout <segundos>", "tiempo máximo del análisis (por defecto, 60)", positiveInt)
  .option("--max-files <n>", "archivos máximos a indexar (por defecto, 20000)", positiveInt)
  .option(
    "--max-file-size <bytes>",
    "tamaño máximo de un archivo leído (por defecto, 1 MiB)",
    positiveInt,
  )
  .action(async (root: string, opts: AnalyzeCliOptions) => {
    const limits: Partial<Limits> = {};
    if (opts.timeout !== undefined) limits.timeoutMs = opts.timeout * 1000;
    if (opts.maxFiles !== undefined) limits.maxFiles = opts.maxFiles;
    if (opts.maxFileSize !== undefined) limits.maxFileBytes = opts.maxFileSize;

    let result;
    try {
      result = await analyze(root, {
        limits,
        ...(opts.name === undefined ? {} : { name: opts.name }),
      });
    } catch (error) {
      const access = error instanceof RepoAccessError;
      console.error(`error: ${error instanceof Error ? error.message : error}`);
      process.exitCode = access ? 2 : 1;
      return;
    }

    // Los mensajes van a stderr: stdout queda solo para el grafo (se puede redirigir a un archivo).
    for (const w of result.warnings) {
      console.error(
        `advertencia [${w.code}]${w.path === undefined ? "" : ` ${w.path}`}: ${w.message}`,
      );
    }
    const { nodes, edges, findings } = result.graph;
    const partial = result.truncated ? " (parcial: se alcanzó un límite)" : "";
    console.error(
      `grafo: ${nodes.length} nodos, ${edges.length} aristas, ${findings.length} hallazgos${partial}`,
    );
    for (const line of coverageSummary(result.graph.coverage)) console.error(line);

    const json = `${JSON.stringify(result.graph, null, 2)}\n`;
    if (opts.output === undefined) {
      process.stdout.write(json);
      return;
    }
    try {
      await writeFile(opts.output, json, { encoding: "utf8" });
    } catch (error) {
      console.error(
        `error: no se pudo escribir ${opts.output}: ${error instanceof Error ? error.message : error}`,
      );
      process.exitCode = 2;
    }
  });

interface PushCliOptions {
  api?: string;
  workspace?: string;
  project?: string;
  timeout?: number;
}

program
  .command("push")
  .description(
    "sube un graph.json a la API de Infra Map (token en la variable de entorno INFRA_MAP_TOKEN)",
  )
  .argument("<archivo>", "ruta al graph.json, o - para leerlo de la entrada estándar")
  .option("--api <url>", "URL base de la API (o INFRA_MAP_API); https salvo localhost")
  .option("--workspace <id>", "id del workspace (o INFRA_MAP_WORKSPACE)")
  .option("--project <id>", "id del proyecto (o INFRA_MAP_PROJECT)")
  .option(
    "--timeout <segundos>",
    `tiempo máximo de la subida (por defecto, 30; máximo ${MAX_PUSH_TIMEOUT_SECONDS})`,
    positiveInt,
  )
  .action(async (file: string, opts: PushCliOptions) => {
    // El token solo sale del entorno (ADR-033, B11): una opción quedaría en el historial y en `ps`.
    let target: PushTarget;
    try {
      target = resolvePushTarget({
        api: opts.api ?? process.env.INFRA_MAP_API,
        workspace: opts.workspace ?? process.env.INFRA_MAP_WORKSPACE,
        project: opts.project ?? process.env.INFRA_MAP_PROJECT,
        token: process.env.INFRA_MAP_TOKEN,
        timeoutSeconds: opts.timeout,
      });
    } catch (error) {
      if (!(error instanceof PushConfigError)) throw error;
      console.error(`error: ${error.message}`);
      process.exitCode = 2;
      return;
    }

    const text = await readGraphText(file);
    if (text === undefined) return;
    // Validar antes de subir: un grafo roto no gasta la cuota ni el límite de peticiones.
    const validation = parseGraphJson(text);
    if (!validation.ok) {
      for (const line of describeValidation(validation)) console.error(line);
      console.error("error: el grafo no es válido; no se ha subido");
      process.exitCode = 2;
      return;
    }

    const result = await pushGraph(text, target, {
      userAgent: `infra-map-cli/${analyzer}`,
    });
    const { message, exitCode } = describePush(result);
    (exitCode === 0 ? console.log : console.error)(message);
    process.exitCode = exitCode;
  });

/** Códigos de salida: 0 subido, 1 rechazado, 2 entrada o configuración, 3 reintentable. */
function describePush(result: PushResult): { message: string; exitCode: number } {
  switch (result.kind) {
    case "uploaded":
      return {
        message: result.duplicate
          ? `sin cambios: el grafo es igual al último análisis (${result.analysisId})`
          : `subido: análisis ${result.analysisId}`,
        exitCode: 0,
      };
    case "rejected": {
      const code = result.code === undefined ? "" : ` (${result.code})`;
      const issues = result.issues === undefined ? "" : `, ${result.issues} problemas`;
      return {
        message: `error: la API rechazó la subida: ${result.status}${code}${issues}`,
        exitCode: 1,
      };
    }
    case "unavailable":
      return { message: `error: no se pudo subir (${UNAVAILABLE[result.reason]})`, exitCode: 3 };
    case "unexpected":
      return {
        message:
          result.reason === "redirect"
            ? `error: la API respondió con una redirección (${result.status}); no se sigue`
            : `error: respuesta inesperada de la API (${result.status})`,
        exitCode: 3,
      };
  }
}

const UNAVAILABLE: Record<Extract<PushResult, { kind: "unavailable" }>["reason"], string> = {
  network: "error de red",
  timeout: "se agotó el tiempo",
  rate_limited: "demasiadas peticiones; reinténtalo más tarde",
  server: "error del servidor",
};

/**
 * Lee un graph.json (o la entrada estándar con `-`) sin pasar de `DEFAULT_MAX_BYTES` (ADR-009).
 * Si falla, escribe el error, pone el código de salida 2 y devuelve `undefined`.
 */
async function readGraphText(file: string): Promise<string | undefined> {
  try {
    if (file === "-") {
      const text = await readStdin(DEFAULT_MAX_BYTES);
      if (text === undefined) {
        console.error(`error: la entrada estándar supera ${DEFAULT_MAX_BYTES} bytes`);
        process.exitCode = 2;
      }
      return text;
    }
    // Tamaño y lectura usan el mismo descriptor: si el archivo se reemplaza en medio, no se cuela
    // otro.
    const handle = await open(file, "r");
    try {
      const { size } = await handle.stat();
      if (size > DEFAULT_MAX_BYTES) {
        console.error(`error: ${file} pesa ${size} bytes (máximo ${DEFAULT_MAX_BYTES})`);
        process.exitCode = 2;
        return undefined;
      }
      return await handle.readFile({ encoding: "utf8" });
    } finally {
      await handle.close();
    }
  } catch (error) {
    console.error(
      `error: no se pudo leer ${file}: ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 2;
    return undefined;
  }
}

async function readStdin(maxBytes: number): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.byteLength;
    if (size > maxBytes) {
      process.stdin.destroy();
      return undefined;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function positiveInt(value: string): number {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n <= 0) {
    throw new InvalidArgumentError("debe ser un entero positivo");
  }
  return n;
}

await program.parseAsync(process.argv);
