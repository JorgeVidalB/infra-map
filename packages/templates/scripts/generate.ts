import { writeFileSync } from "node:fs";
import path from "node:path";
import { readTemplates } from "./read-templates.ts";

// Mete las plantillas en un JSON, para que la API las lleve dentro sin leer el disco.
const OUTPUT = path.resolve(import.meta.dirname, "../src/templates.generated.json");
writeFileSync(OUTPUT, `${JSON.stringify(readTemplates(), null, 2)}\n`);
