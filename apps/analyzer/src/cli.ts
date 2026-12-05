#!/usr/bin/env node
/**
 * CLI `infra-map` (ADR-003). Solo traduce argumentos a llamadas al core y escribe en consola.
 */
import { open } from "node:fs/promises";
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

await program.parseAsync(process.argv);
