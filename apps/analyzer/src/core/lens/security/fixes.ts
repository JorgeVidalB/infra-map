/**
 * Arreglos de avisos (tarea 11.2, ADR-061): cambia un valor ya escrito (`secure: false` por `true`) en
 * los lugares que señala el informe. Usa las mismas reglas que dieron el aviso, así que solo cambia lo
 * que el analizador reconoce.
 *
 * Al terminar, el archivo se vuelve a analizar: si el aviso sigue, o aparece otro, no hay arreglo.
 * Lo que no se sabe cambiar se devuelve en `pending`; nunca se adivina.
 */
import type { FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { codeLanguage, hasLongLine, isGeneratedCode } from "../../code/files.ts";
import type { CodeLanguage } from "../../code/languages.ts";
import type { CodeParser } from "../../code/parser.ts";
import { DEFAULT_CODE_LIMITS } from "../../limits.ts";
import { codeHits, compileQueries, type Compiled, type Patch } from "./security.ts";

export interface FixRequest {
  /** Ruta en el repositorio. */
  path: string;
  text: string;
  ruleId: FixableRuleId;
  /** Líneas del aviso en este archivo, según el mapa. */
  lines: readonly number[];
}

export interface FileFix {
  /** Sin solaparse y en orden. Vacío: en este archivo no hay nada que se sepa arreglar. */
  patches: Patch[];
  /** Líneas pedidas que quedan arregladas. */
  fixed: number[];
  /** Líneas pedidas que hay que arreglar a mano. */
  pending: number[];
}

interface FileState {
  hits: ReturnType<typeof codeHits>;
  /** El archivo tiene partes que la gramática no entiende. */
  broken: boolean;
}

/** Aplica los cambios, que van en orden y sin solaparse. */
export function applyPatches(text: string, patches: readonly Patch[]): string {
  let out = "";
  let from = 0;
  for (const patch of patches) {
    out += text.slice(from, patch.start) + patch.text;
    from = patch.end;
  }
  return out + text.slice(from);
}

/** Calcula el arreglo de un archivo. Falla con `CodeTimeoutError` si tarda demasiado. */
export async function fixFile(code: CodeParser, request: FixRequest): Promise<FileFix> {
  const { path, text, ruleId } = request;
  const lines = [...new Set(request.lines)].toSorted((a, b) => a - b);
  const nothing: FileFix = { patches: [], fixed: [], pending: lines };
  const language = codeLanguage(path);
  // Lo mismo que el análisis se salta: de ahí no puede salir un aviso de estas reglas.
  if (language === undefined || hasLongLine(text) || isGeneratedCode(text, language)) {
    return nothing;
  }
  if (Buffer.byteLength(text) > DEFAULT_CODE_LIMITS.maxFileBytes) return nothing;

  const queries: Compiled = new Map();
  await compileQueries(code, language, queries);
  const read = (content: string) => readHits(code, queries, { path, language, text: content });

  const before = await read(text);
  const wanted = before.hits.filter(
    (hit) => hit.ruleId === ruleId && lines.includes(hit.line ?? 0),
  );
  // Una línea con algún aviso sin arreglo queda entera a mano: el aviso no desaparecería.
  const manual = new Set(wanted.filter((hit) => hit.patch === undefined).map((hit) => hit.line));
  const chosen = wanted.filter((hit) => !manual.has(hit.line));
  const patches = inOrder(chosen.flatMap((hit) => hit.patch ?? []));
  if (patches.length === 0) return nothing;

  const after = await read(applyPatches(text, patches));
  const expected = before.hits.filter((hit) => !chosen.includes(hit));
  if (after.broken !== before.broken || !sameHits(after.hits, expected)) return nothing;

  const done = new Set(chosen.map((hit) => hit.line));
  return {
    patches,
    fixed: lines.filter((line) => done.has(line)),
    pending: lines.filter((line) => !done.has(line)),
  };
}

function readHits(
  code: CodeParser,
  queries: Compiled,
  { path, language, text }: { path: string; language: CodeLanguage; text: string },
): Promise<FileState> {
  const deadline = performance.now() + DEFAULT_CODE_LIMITS.fileTimeoutMs;
  const slash = path.lastIndexOf("/");
  const place = { path, name: path.slice(slash + 1), dir: path.slice(0, Math.max(slash, 0)) };
  const file = { file: place, language, owner: "", deadline };
  return code.withTree(language, text, deadline, (root) => ({
    hits: codeHits(file, root, queries, code),
    broken: root.hasError,
  }));
}

/** En orden y sin repetir: dos avisos pueden señalar el mismo valor. */
function inOrder(patches: readonly Patch[]): Patch[] {
  return [...new Map(patches.map((patch) => [patch.start, patch])).values()].toSorted(
    (a, b) => a.start - b.start,
  );
}

/** Los mismos avisos en las mismas líneas: un arreglo nunca añade ni quita líneas. */
function sameHits(a: FileState["hits"], b: FileState["hits"]): boolean {
  const keys = (hits: FileState["hits"]) =>
    hits
      .map((hit) => `${hit.line} ${hit.ruleId} ${hit.message}`)
      .toSorted()
      .join("\n");
  return keys(a) === keys(b);
}
