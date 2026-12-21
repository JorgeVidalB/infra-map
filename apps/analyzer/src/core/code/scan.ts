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
 * - Con `text` (lente de seguridad, ADR-029), también se leen como texto la configuración y el
 *   código fuera de los contenedores, sin parsearlos.
 */
import type { Node } from "@infra-map/graph-schema";
import type { Diagnostics } from "../diagnostics.ts";
import type { CodeLimits } from "../limits.ts";
import { compare, type RepoFile, type RepoReader } from "../repo/reader.ts";
import { codeLanguage, hasLongLine, isGeneratedCode } from "./files.ts";
import type { CodeLanguage } from "./languages.ts";
import { CodeTimeoutError, type CodeParser, type SyntaxNode } from "./parser.ts";

export interface CodeFile {
  file: RepoFile;
  language: CodeLanguage;
  /** Id del contenedor al que pertenece. */
  owner: string;
  /** Plazo del archivo (`performance.now()`), para las consultas. */
  deadline: number;
}

/** Archivo leído como texto (código o configuración), con su dueño. */
export interface TextFile {
  file: RepoFile;
  /** Id del contenedor al que pertenece, o el de `fallbackOwner` si no está en ninguno. */
  owner: string;
  text: string;
}

/**
 * Lectura como texto (ADR-029, S2): además del código de los contenedores, los archivos que
 * acepta `include` y el código que queda fuera de todo contenedor. `visit` recibe cada uno, antes
 * de parsear el código. Comparten los límites del recorrido.
 */
export interface TextScan {
  include: (file: RepoFile) => boolean;
  /** Dueño de los archivos que no están en ningún contenedor (el nodo sistema). */
  fallbackOwner: string | undefined;
  visit: (file: TextFile) => void;
}

export interface ScanInput {
  repo: RepoReader;
  source: string;
  signal: AbortSignal;
  nodes: readonly Node[];
  code: CodeParser;
  diagnostics: Diagnostics;
  limits: CodeLimits;
  text?: TextScan | undefined;
  /**
   * Filtro de parseo (lente de datos, ADR-031): con el texto ya leído, decide si el archivo de
   * código se parsea. Por defecto, todos. Así una lente no parsea miles de archivos que no mira.
   */
  shouldParse?: ((file: RepoFile, text: string) => boolean) | undefined;
  /**
   * Se llama una vez por lenguaje, antes de parsear su primer archivo (ADR-046): las lentes
   * compilan ahí sus consultas, así que solo se cargan las gramáticas que el repo usa.
   */
  prepare?: ((language: CodeLanguage) => Promise<void>) | undefined;
}

/**
 * Pasa cada archivo de código de un contenedor, ya parseado, a `visit` (y antes, si se pide, su
 * texto a `text.visit`). Devuelve `true` si paró en un límite.
 * `visit` es síncrono: el árbol se libera en cuanto termina.
 */
export async function scanCode(
  input: ScanInput,
  visit: (file: CodeFile, root: SyntaxNode) => void,
): Promise<boolean> {
  const prepared = new Set<CodeLanguage>();
  const { repo, signal, code, diagnostics, limits, text } = input;
  const owners = containers(input.nodes, input.source);
  let files = 0;
  let bytes = 0;
  for (const file of repo.files()) {
    signal.throwIfAborted();
    const language = codeLanguage(file.path);
    const container = ownerOf(file.path, owners);
    // Se parsea el código de los contenedores; el resto solo se lee si lo pide `text`.
    const parse = language !== undefined && container !== undefined;
    const textOnly = !parse && text !== undefined && (language !== undefined || text.include(file));
    if (!parse && !textOnly) continue;
    const owner = container ?? text?.fallbackOwner;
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
    // Generado con la cabecera estándar (ej. `.pb.go`): se salta sin aviso (ADR-039, G7).
    if (language !== undefined && isGeneratedCode(read.text, language)) continue;
    text?.visit({ file, owner, text: read.text });
    if (!parse || language === undefined) continue;
    if (input.shouldParse && !input.shouldParse(file, read.text)) continue;
    if (input.prepare && !prepared.has(language)) {
      prepared.add(language);
      // oxlint-disable-next-line no-await-in-loop -- una vez por lenguaje, antes de su plazo
      await input.prepare(language);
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

export interface Container {
  /** Carpeta con `/` final; `""` para la raíz. */
  prefix: string;
  id: string;
}

/** Contenedores con carpeta, del más profundo al menos profundo. */
export function containers(nodes: readonly Node[], source: string): Container[] {
  const list: Container[] = [];
  for (const node of nodes) {
    const location = node.location;
    if (location?.repo !== source || !location.path.endsWith("/")) continue;
    const prefix = location.path === "./" ? "" : location.path;
    list.push({ prefix, id: node.id });
  }
  return list.toSorted((a, b) => b.prefix.length - a.prefix.length || compare(a.id, b.id));
}

/** Id del contenedor más profundo cuya carpeta contiene la ruta. */
export function ownerOf(filePath: string, owners: readonly Container[]): string | undefined {
  return owners.find((c) => filePath.startsWith(c.prefix))?.id;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
