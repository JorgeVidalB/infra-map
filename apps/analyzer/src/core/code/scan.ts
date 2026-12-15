/**
 * Recorrido de los archivos de código para las lentes (ADR-028, L3 y L4).
 *
 * - Solo archivos con gramática (`codeLanguage`) que están dentro de un contenedor: el nodo más
 *   profundo cuya carpeta (`location.path` acabado en `/`) contiene el archivo.
 * - En orden de ruta y en serie, para que el presupuesto se reparta siempre igual.
 * - Límites propios: archivos, bytes por archivo y en total, y plazo por archivo. Al llegar a uno,
 *   se para con un aviso y el resultado queda marcado como parcial.
 * - Un archivo que no se puede leer, minificado o que tarda demasiado se salta con un aviso que
 *   solo dice el motivo: nunca su contenido.
 */
import type { Node } from "@infra-map/graph-schema";
import type { Diagnostics } from "../diagnostics.ts";
import type { CodeLimits } from "../limits.ts";
import { compare, type RepoFile, type RepoReader } from "../repo/reader.ts";
import { codeLanguage, hasLongLine, type CodeLanguage } from "./files.ts";
import { CodeTimeoutError, type CodeParser, type SyntaxNode } from "./parser.ts";

export interface CodeFile {
  file: RepoFile;
  language: CodeLanguage;
  /** Id del contenedor al que pertenece. */
  owner: string;
  /** Plazo del archivo (`performance.now()`), para las consultas. */
  deadline: number;
}

export interface ScanInput {
  repo: RepoReader;
  source: string;
  signal: AbortSignal;
  nodes: readonly Node[];
  code: CodeParser;
  diagnostics: Diagnostics;
  limits: CodeLimits;
}

/**
 * Pasa cada archivo de código, ya parseado, a `visit`. Devuelve `true` si paró en un límite.
 * `visit` es síncrono: el árbol se libera en cuanto termina.
 */
export async function scanCode(
  input: ScanInput,
  visit: (file: CodeFile, root: SyntaxNode) => void,
): Promise<boolean> {
  const { repo, signal, code, diagnostics, limits } = input;
  const owners = containers(input.nodes, input.source);
  let files = 0;
  let bytes = 0;
  for (const file of repo.files()) {
    signal.throwIfAborted();
    const language = codeLanguage(file.path);
    if (language === undefined) continue;
    const owner = ownerOf(file.path, owners);
    if (owner === undefined) continue;
    if (files >= limits.maxFiles) {
      diagnostics.warn("code-limit", `máximo ${limits.maxFiles} archivos de código`);
      return true;
    }
    files++;
    // oxlint-disable-next-line no-await-in-loop -- en serie a propósito (presupuesto determinista)
    const read = await repo.readText(file.path, { maxBytes: limits.maxFileBytes });
    if (!read.ok) {
      if (read.reason === "budget") return true;
      continue;
    }
    bytes += Buffer.byteLength(read.text);
    if (bytes > limits.maxTotalBytes) {
      diagnostics.warn("code-limit", `máximo ${limits.maxTotalBytes} bytes de código`, file.path);
      return true;
    }
    if (hasLongLine(read.text)) {
      diagnostics.warn("code-skipped", "minificado o generado (líneas muy largas)", file.path);
      continue;
    }
    const deadline = performance.now() + limits.fileTimeoutMs;
    try {
      // oxlint-disable-next-line no-await-in-loop -- en serie a propósito (un parser compartido)
      await code.withTree(language, read.text, deadline, (root) =>
        visit({ file, language, owner, deadline }, root),
      );
    } catch (error) {
      signal.throwIfAborted();
      // Solo el tipo de error: su mensaje podría citar el código.
      const reason = error instanceof CodeTimeoutError ? "tiempo agotado" : errorName(error);
      diagnostics.warn("code-skipped", `no se pudo analizar (${reason})`, file.path);
    }
  }
  return false;
}

interface Container {
  /** Carpeta con `/` final; `""` para la raíz. */
  prefix: string;
  id: string;
}

/** Contenedores con carpeta, del más profundo al menos profundo. */
function containers(nodes: readonly Node[], source: string): Container[] {
  const list: Container[] = [];
  for (const node of nodes) {
    const location = node.location;
    if (location?.repo !== source || !location.path.endsWith("/")) continue;
    const prefix = location.path === "./" ? "" : location.path;
    list.push({ prefix, id: node.id });
  }
  return list.toSorted((a, b) => b.prefix.length - a.prefix.length || compare(a.id, b.id));
}

function ownerOf(filePath: string, owners: readonly Container[]): string | undefined {
  return owners.find((c) => filePath.startsWith(c.prefix))?.id;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
