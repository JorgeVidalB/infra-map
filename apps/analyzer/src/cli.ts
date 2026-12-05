#!/usr/bin/env node
/**
 * CLI `infra-map` (ADR-003). Solo traduce argumentos a llamadas al core y escribe en consola.
 */
import { open, writeFile } from "node:fs/promises";
import { DEFAULT_MAX_BYTES, parseGraphJson } from "@infra-map/graph-schema";
import { Command, InvalidArgumentError } from "commander";
import {
  analyze,
  describeValidation,
  getVersionInfo,
  RepoAccessError,
  type Limits,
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
    let text: string;
    try {
      // Revisar el tamaño antes de leer para no cargar archivos enormes (ADR-009). Tamaño y
      // lectura usan el mismo descriptor: si el archivo se reemplaza en medio, no se cuela otro.
      const handle = await open(file, "r");
      try {
        const { size } = await handle.stat();
        if (size > DEFAULT_MAX_BYTES) {
          console.error(`error: ${file} pesa ${size} bytes (máximo ${DEFAULT_MAX_BYTES})`);
          process.exitCode = 2;
          return;
        }
        text = await handle.readFile({ encoding: "utf8" });
      } finally {
        await handle.close();
      }
    } catch (error) {
      console.error(
        `error: no se pudo leer ${file}: ${error instanceof Error ? error.message : error}`,
      );
      process.exitCode = 2;
      return;
    }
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

function positiveInt(value: string): number {
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n <= 0) {
    throw new InvalidArgumentError("debe ser un entero positivo");
  }
  return n;
}

await program.parseAsync(process.argv);
