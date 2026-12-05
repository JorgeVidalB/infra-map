import { DEFAULT_MAX_BYTES, parseGraphJson, type ValidationResult } from "@infra-map/graph-schema";

/**
 * Lee y valida un graph.json elegido por el usuario (arrastrar o seleccionar archivo, fase 4.1).
 * Revisa el tamaño antes de leerlo para no cargar en memoria archivos enormes (ADR-009).
 */
export async function readGraphFile(
  file: Blob,
  maxBytes: number = DEFAULT_MAX_BYTES,
): Promise<ValidationResult> {
  if (file.size > maxBytes) {
    const message = `archivo demasiado grande: ${file.size} bytes (máximo ${maxBytes})`;
    return { ok: false, errors: [{ path: "/", message }], warnings: [] };
  }
  return parseGraphJson(await file.text(), { maxBytes });
}
