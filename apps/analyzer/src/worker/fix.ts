/**
 * Arreglar un aviso (ADR-061, A4). La API manda los archivos y aquí solo se calcula qué cambiar: este
 * proceso no tiene permiso para leer ni escribir en GitHub.
 */
import { FIXABLE_RULE_IDS, type FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { CodeParser } from "../core/code/parser.ts";
import { fixFile, type FileFix } from "../core/lens/security/fixes.ts";
import { WorkerError } from "./errors.ts";

interface FixFile {
  path: string;
  text: string;
  lines: number[];
}

export interface FixWork {
  ruleId: FixableRuleId;
  files: FixFile[];
}

function isFixFile(value: unknown): value is FixFile {
  if (typeof value !== "object" || value === null) return false;
  const { path, text, lines } = value as Record<string, unknown>;
  return (
    typeof path === "string" &&
    typeof text === "string" &&
    Array.isArray(lines) &&
    lines.every(Number.isSafeInteger)
  );
}

/** El arreglo que pide la API, o nada si el trabajo es un análisis. */
export function readFixWork(data: unknown): FixWork | undefined {
  if (typeof data !== "object" || data === null || !("fix" in data)) return undefined;
  const { ruleId, files } = (data.fix ?? {}) as Record<string, unknown>;
  const rule = FIXABLE_RULE_IDS.find((id) => id === ruleId);
  if (rule === undefined || !Array.isArray(files) || !files.every(isFixFile)) {
    throw new WorkerError("internal");
  }
  return { ruleId: rule, files };
}

/** Los cambios de cada archivo. Uno que no se entiende, o tarda demasiado, queda sin cambios. */
export async function fixFiles(
  { ruleId, files }: FixWork,
  signal: AbortSignal,
): Promise<(FileFix & { path: string })[]> {
  const code = await CodeParser.create();
  try {
    const fixes = [];
    for (const { path, text, lines } of files) {
      signal.throwIfAborted();
      let fix: FileFix;
      try {
        // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
        fix = await fixFile(code, { path, text, lines, ruleId });
      } catch {
        fix = { patches: [], fixed: [], pending: lines };
      }
      fixes.push({ path, ...fix });
    }
    return fixes;
  } finally {
    code.delete();
  }
}
