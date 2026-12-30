/**
 * Claves que se escriben en un archivo y se usan en otro (ADR-067), en JavaScript, TypeScript, Python y Go.
 * Corre cuando ya se leyó todo el código: vuelve a abrir solo los archivos a los que apunta una clave.
 */
import type { CodeLimits } from "../../limits.ts";
import type { CodeParser, SyntaxNode } from "../../code/parser.ts";
import { codeLanguage, hasLongLine } from "../../code/files.ts";
import { family, type Family } from "../../code/languages.ts";
import type { RepoFile, RepoReader } from "../../repo/reader.ts";
import { isDevelopmentFile, isSampleFile, KeyFinder, lineOf, type ImportedKey } from "./keys.ts";
import { children, moduleFiles, readModule } from "./modules.ts";

/** Archivos que puede haber entre el uso y la clave. */
const MAX_HOPS = 5;

/** Archivos que se vuelven a leer en un análisis. */
const MAX_READS = 500;

export interface LocatedKey {
  path: string;
  line: number;
  isFallback: boolean;
}

type Outcome = LocatedKey | ImportedKey | "missing" | undefined;

export interface ResolverInput {
  repo: RepoReader;
  code: CodeParser;
  signal: AbortSignal;
  limits: CodeLimits;
}

export class ImportedKeys {
  readonly #input: ResolverInput;
  #reads = 0;

  constructor(input: ResolverInput) {
    this.#input = input;
  }

  /** Dónde está escrita la clave que usa `file`, si se sabe con seguridad. */
  async locate(file: RepoFile, key: ImportedKey, hops = MAX_HOPS): Promise<LocatedKey | undefined> {
    const language = codeLanguage(file.path);
    const found =
      hops === 0 || language === undefined
        ? undefined
        : await this.#inModules(file, family(language), key, hops);
    if (found) return { ...found, isFallback: found.isFallback || key.isFallback };
    const line = key.fallbackLine;
    return line === undefined ? undefined : { path: file.path, line, isFallback: true };
  }

  async #inModules(
    from: RepoFile,
    language: Family,
    key: ImportedKey,
    hops: number,
  ): Promise<LocatedKey | undefined> {
    const located: LocatedKey[] = [];
    for (const module of key.modules) {
      const name = { module, path: key.path };
      // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
      const { files, path } = await moduleFiles(this.#input.repo, language, from.dir, name);
      for (const target of files) {
        if (target === from.path) continue;
        // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
        const outcome = await this.#exported(target, path);
        if (outcome === "missing") continue;
        const file = fileOf(target);
        const next =
          outcome && "kind" in outcome
            ? // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
              await this.locate(file, outcome, hops - 1)
            : outcome;
        // Un valor que no está escrito: la clave puede ser ese.
        if (!next) return undefined;
        located.push(next);
      }
    }
    return located.find((item) => item.isFallback) ?? located[0];
  }

  async #exported(path: string, names: readonly string[]): Promise<Outcome> {
    return this.#withTree(path, (root, language): Outcome => {
      const key = new KeyFinder(root, language).exported(names);
      if (key === undefined || key === "missing" || key.kind === "imported") return key;
      return { path, line: lineOf(key.node), isFallback: key.kind === "fallback" };
    });
  }

  /**
   * Si toda configuración de Django que carga `file` con `import *` cambia `SECRET_KEY`: la de `file` solo
   * queda para desarrollar. Con una que no la cambie, o que solo lo haga a veces, no.
   */
  async isReplacedSetting(file: RepoFile): Promise<boolean> {
    const { repo } = this.#input;
    let isReplaced = false;
    for (const other of repo.listDir(file.dir)) {
      if (other.path === file.path || !other.name.endsWith(".py")) continue;
      if (isSampleFile(other) || isDevelopmentFile(other)) continue;
      // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
      const found = await this.#withTree(other.path, (root) => ({
        stars: readModule(root, "python").stars,
        replaces: alwaysAssigns(root, "SECRET_KEY"),
      }));
      for (const module of found?.stars ?? []) {
        const name = { module, path: [] };
        // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
        const { files } = await moduleFiles(repo, "python", other.dir, name);
        if (!files.includes(file.path)) continue;
        if (!found?.replaces) return false;
        isReplaced = true;
      }
    }
    return isReplaced;
  }

  async #withTree<T>(
    path: string,
    use: (root: SyntaxNode, language: Family) => T,
  ): Promise<T | undefined> {
    const { repo, code, signal, limits } = this.#input;
    signal.throwIfAborted();
    const isJson = path.endsWith(".json");
    const language = isJson ? "javascript" : codeLanguage(path);
    if (language === undefined || ++this.#reads > MAX_READS) return undefined;
    const read = await repo.readText(path, { maxBytes: limits.maxFileBytes });
    if (!read.ok || hasLongLine(read.text)) return undefined;
    // Un JSON importado es lo que exporta el módulo; en la misma línea, para no moverlas.
    const text = isJson ? `module.exports = ${read.text}` : read.text;
    try {
      return await code.withTree(language, text, performance.now() + limits.fileTimeoutMs, (root) =>
        use(root, family(language)),
      );
    } catch {
      // Tarda demasiado o no se entiende: no se sabe. El recorrido ya lo dejó en los avisos.
      signal.throwIfAborted();
      return undefined;
    }
  }
}

export function fileOf(path: string): RepoFile {
  const slash = path.lastIndexOf("/");
  return { path, dir: path.slice(0, Math.max(slash, 0)), name: path.slice(slash + 1) };
}

/** Si el bloque de Python asigna el nombre siempre: suelto, o en todas las ramas de un `if`. */
function alwaysAssigns(block: SyntaxNode, name: string): boolean {
  return children(block).some((statement) => {
    if (statement.type === "expression_statement") {
      const [assignment] = children(statement);
      return (
        assignment?.type === "assignment" && assignment.childForFieldName("left")?.text === name
      );
    }
    if (statement.type !== "if_statement") return false;
    const branches = children(statement).slice(1);
    return (
      branches.at(-1)?.type === "else_clause" &&
      branches.every((branch) => {
        const body = branch.type === "block" ? branch : children(branch).at(-1);
        return body !== undefined && alwaysAssigns(body, name);
      })
    );
  });
}
