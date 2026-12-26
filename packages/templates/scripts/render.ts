import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isTemplateId, renderTemplate } from "../src/index.ts";

// Crea una pieza en el disco para probarla: node scripts/render.ts <plantilla> <nombre> <carpeta>
const [id = "", name = "", output = ""] = process.argv.slice(2);
if (!isTemplateId(id) || output === "") {
  throw new Error("Uso: render <plantilla> <nombre> <carpeta>");
}
for (const file of renderTemplate(id, name)) {
  const target = path.join(output, file.path);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, file.text, { flag: "wx" });
}
