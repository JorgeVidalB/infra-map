import { writeFile } from "node:fs/promises";

import { generateOpenapi } from "../src/openapi.ts";

// Regenera docs/api/openapi.json (ADR-033, B9). Un test falla si no coincide con las rutas.
const target = new URL("../../../docs/api/openapi.json", import.meta.url);
await writeFile(target, `${JSON.stringify(await generateOpenapi(), null, 2)}\n`);
console.log("docs/api/openapi.json actualizado");
