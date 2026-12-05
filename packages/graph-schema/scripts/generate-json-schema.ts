/**
 * Genera graph.schema.json (JSON Schema 2020-12) a partir del esquema TypeBox.
 * Es el archivo que pueden usar consumidores externos (editores, otros lenguajes).
 * Uso: pnpm --filter @infra-map/graph-schema generate
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { toJsonSchema } from "../src/json-schema.ts";

const target = fileURLToPath(new URL("../graph.schema.json", import.meta.url));
writeFileSync(target, toJsonSchema());
console.log(`Escrito ${target}`);
