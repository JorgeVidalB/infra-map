/**
 * Adaptador de tree-sitter (ADR-027, C1): el único módulo que importa `web-tree-sitter`.
 *
 * - Las gramáticas se cargan desde el `.wasm` de su paquete. Su módulo nativo no se compila
 *   (`allowBuilds: false`), así que nunca corre código de instalación.
 * - El parser y los árboles viven en la memoria del WASM: un archivo hostil no puede corromper la
 *   del proceso. Cada árbol se libera al terminar con él (`withTree`).
 * - Parseo y consultas tienen un plazo por archivo: al vencer se cancelan y el archivo se salta.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Language, Parser, Query, type Node, type Tree } from "web-tree-sitter";
import type { CodeLanguage } from "./files.ts";

export type { Node as SyntaxNode, Query as CodeQuery } from "web-tree-sitter";

/** `.wasm` de cada gramática, dentro de su paquete. */
const GRAMMARS: Readonly<Record<CodeLanguage, string>> = {
  javascript: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  typescript: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  tsx: "tree-sitter-typescript/tree-sitter-tsx.wasm",
  python: "tree-sitter-python/tree-sitter-python.wasm",
  go: "tree-sitter-go/tree-sitter-go.wasm",
};

/** Máximo de coincidencias en curso de una consulta (protege de consultas que explotan). */
const MATCH_LIMIT = 1024;

const require = createRequire(import.meta.url);
let runtime: Promise<void> | undefined;

/** Captura de una consulta: su nombre (sin `@`) y el nodo. */
export interface Capture {
  name: string;
  node: Node;
}

/** El parseo o la consulta superó el plazo del archivo. */
export class CodeTimeoutError extends Error {
  override name = "CodeTimeoutError";
}

/** Parser de código con gramáticas y consultas en caché. Hay que liberarlo con `delete`. */
export class CodeParser {
  readonly #parser: Parser;
  readonly #languages = new Map<CodeLanguage, Language>();
  readonly #queries = new Map<string, Query>();

  private constructor(parser: Parser) {
    this.#parser = parser;
  }

  static async create(): Promise<CodeParser> {
    runtime ??= Parser.init();
    await runtime;
    return new CodeParser(new Parser());
  }

  /**
   * Parsea `text`, pasa el árbol a `use` y lo libera después. Lanza `CodeTimeoutError` si el
   * parseo supera `deadline` (`performance.now()`).
   */
  async withTree<T>(
    language: CodeLanguage,
    text: string,
    deadline: number,
    use: (root: Node) => T,
  ): Promise<T> {
    this.#parser.setLanguage(await this.#language(language));
    let tree: Tree | null = null;
    try {
      tree = this.#parser.parse(text, null, { progressCallback: expired(deadline) });
      if (tree === null) throw new CodeTimeoutError("parseo cancelado");
      return use(tree.rootNode);
    } finally {
      tree?.delete();
      this.#parser.reset();
    }
  }

  /** Compila (una vez) la consulta `source` para `language`. */
  async query(language: CodeLanguage, source: string): Promise<Query> {
    const key = `${language}\0${source}`;
    const cached = this.#queries.get(key);
    if (cached) return cached;
    const query = new Query(await this.#language(language), source);
    query.matchLimit = MATCH_LIMIT;
    this.#queries.set(key, query);
    return query;
  }

  /** Coincidencias de `query` bajo `root`, cada una como su lista de capturas. */
  matches(query: Query, root: Node, deadline: number): Capture[][] {
    let cancelled = false;
    const isExpired = expired(deadline);
    const found = query.matches(root, {
      matchLimit: MATCH_LIMIT,
      progressCallback: () => {
        cancelled ||= isExpired();
        return cancelled;
      },
    });
    if (cancelled) throw new CodeTimeoutError("consulta cancelada");
    return found.map((match) => match.captures.map(({ name, node }) => ({ name, node })));
  }

  delete(): void {
    for (const query of this.#queries.values()) query.delete();
    this.#queries.clear();
    this.#parser.delete();
  }

  async #language(language: CodeLanguage): Promise<Language> {
    const cached = this.#languages.get(language);
    if (cached) return cached;
    const bytes = await readFile(require.resolve(GRAMMARS[language]));
    const loaded = await Language.load(new Uint8Array(bytes));
    this.#languages.set(language, loaded);
    return loaded;
  }
}

/** Callback de progreso que cancela (devuelve `true`) al pasar el plazo. */
function expired(deadline: number): () => boolean {
  return () => performance.now() > deadline;
}
