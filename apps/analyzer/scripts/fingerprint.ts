/**
 * Huella del código que decide qué sale en un mapa (ADR-066, H6): el analizador, lo que comparte con la API, las
 * reglas del contrato (ADR-070) y sus dependencias, que van con versión exacta. Cambia sola con cualquier cambio, así que dos mapas con la misma huella
 * se hicieron con las mismas reglas.
 */
import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SOURCES = [
  "apps/analyzer/package.json",
  "apps/analyzer/src/**/*.ts",
  "packages/override/package.json",
  "packages/override/src/**/*.ts",
  // Qué avisa, con qué gravedad y qué forma tiene un mapa. Los textos no cuentan: no cambian lo que se encuentra.
  "packages/graph-schema/src/{alert-rules,constants,problems,schema,scope}.ts",
];

export function sourceFingerprint(): string {
  const files = globSync(SOURCES, { cwd: ROOT })
    .map((file) => file.replaceAll(path.sep, "/"))
    .filter((file) => !file.endsWith(".test.ts") && !file.startsWith("apps/analyzer/src/test/"))
    .toSorted();
  const hash = createHash("sha256");
  for (const file of files) {
    hash
      .update(file)
      .update("\0")
      .update(readFileSync(path.join(ROOT, file)))
      .update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}
