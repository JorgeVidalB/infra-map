import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../templates");

/** Archivos de cada plantilla. Los da git, así que no entra nada instalado ni construido. */
export function readTemplates(): Record<string, Record<string, string>> {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: ROOT, encoding: "utf8" },
  );
  const templates: Record<string, Record<string, string>> = {};
  for (const file of listed.split("\0").filter(Boolean).toSorted()) {
    const [id = "", ...rest] = file.split("/");
    templates[id] ??= {};
    templates[id][rest.join("/")] = readFileSync(path.join(ROOT, file), "utf8");
  }
  return templates;
}
