#!/usr/bin/env node
/**
 * CLI `infra-map` (ADR-003). Solo traduce argumentos a llamadas al core y escribe en consola.
 */
import { readFile, stat } from "node:fs/promises";
import { DEFAULT_MAX_BYTES, parseGraphJson } from "@infra-map/graph-schema";
import { Command } from "commander";
import { describeValidation, getVersionInfo } from "./core/index.ts";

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
      // Revisar el tamaño antes de leer: no cargar en memoria archivos enormes (ADR-009).
      const { size } = await stat(file);
      if (size > DEFAULT_MAX_BYTES) {
        console.error(`error: ${file} pesa ${size} bytes (máximo ${DEFAULT_MAX_BYTES})`);
        process.exitCode = 2;
        return;
      }
      text = await readFile(file, "utf8");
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

await program.parseAsync(process.argv);
