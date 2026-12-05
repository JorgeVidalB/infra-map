#!/usr/bin/env node
/**
 * CLI `infra-map` (ADR-003). Solo traduce argumentos a llamadas al core.
 */
import { Command } from "commander";
import { getVersionInfo } from "./core/index.ts";

const { analyzer, schema } = getVersionInfo();

const program = new Command()
  .name("infra-map")
  .description("Analiza un repositorio y genera un mapa de su infraestructura (graph.json).")
  .version(`${analyzer} (graph-schema ${schema})`, "-v, --version", "muestra la versión");

await program.parseAsync(process.argv);
