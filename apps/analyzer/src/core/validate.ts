import type { ValidationResult } from "@infra-map/graph-schema";

/** Convierte el resultado de la validación en líneas legibles para la consola. */
export function describeValidation(result: ValidationResult): string[] {
  const lines = result.warnings.map((w) => `advertencia ${w.path}: ${w.message}`);
  if (result.ok) {
    const { nodes, edges, findings } = result.graph;
    lines.push(
      `válido: ${nodes.length} nodos, ${edges.length} aristas, ${findings.length} hallazgos (esquema ${result.graph.schemaVersion})`,
    );
  } else {
    lines.push(...result.errors.map((e) => `error ${e.path}: ${e.message}`));
  }
  return lines;
}
