/**
 * Cambia `.infra-map.yaml` desde la web (tarea 11.1, ADR-060): el nombre o la descripción de una pieza,
 * u ocultarla. La biblioteca `yaml` solo dice dónde está cada cosa; el texto se cambia en su sitio, así
 * que lo demás queda igual, byte a byte, con sus comentarios.
 *
 * El archivo es entrada no confiable y puede usar alias o tener entradas mal escritas. En lugar de
 * prever cada caso, al final se vuelve a leer como lo hará el analizador: si los cambios no surten
 * efecto o algo más ha cambiado, no se devuelve nada.
 */
import { isDeepStrictEqual } from "node:util";
import { isMap, isNode, isScalar, isSeq, parseDocument, type YAMLMap } from "yaml";
import { type ParsedOverride, parseOverride } from "./override.ts";
import { YAML_PARSE_OPTIONS } from "./yaml.ts";

/** Cambios que caben en una propuesta. */
export const MAX_EDITS = 50;

/** Lo que cambia de una pieza: su texto, o que deje de verse. */
export type MapEdit =
  | { readonly id: string; readonly hide: true }
  | {
      readonly id: string;
      readonly name?: string | undefined;
      readonly description?: string | undefined;
    };

export type EditResult =
  | { readonly ok: true; readonly text: string }
  /** `invalid_edit`: un cambio no se admite. `invalid_file`: el archivo no se puede cambiar solo. */
  | { readonly ok: false; readonly reason: "invalid_edit" | "invalid_file" };

const HEADER =
  "# Correcciones del mapa de Infra Map. Guía:\n" +
  "# https://github.com/JorgeVidalB/infra-map/blob/main/docs/guias/infra-map-yaml.md\n";

/** Campos de texto de una entrada, en el orden en que se escriben. */
type Fields = Readonly<Record<string, string>>;

type ValidOverride = Extract<ParsedOverride, { ok: true }>;

const invalid = (reason: "invalid_edit" | "invalid_file"): EditResult => ({ ok: false, reason });

/** El campo tal como se guarda: sin espacios alrededor. */
function textFields(edit: MapEdit): Fields {
  if ("hide" in edit) return {};
  const { name, description } = edit;
  return {
    ...(name === undefined ? {} : { name: name.trim() }),
    ...(description === undefined ? {} : { description: description.trim() }),
  };
}

/** Los cambios se comprueban con las reglas del archivo, como si fueran uno nuevo. */
function areValid(edits: readonly MapEdit[]): boolean {
  if (edits.length === 0 || edits.length > MAX_EDITS) return false;
  if (new Set(edits.map((edit) => edit.id)).size !== edits.length) return false;
  const hide = edits.filter((edit) => "hide" in edit).map((edit) => edit.id);
  const nodes = edits
    .filter((edit) => !("hide" in edit))
    .map((edit) => Object.assign({ id: edit.id }, textFields(edit)));
  const parsed = parseOverride(JSON.stringify({ version: 1, nodes, hide }));
  return parsed.ok && parsed.problems.length === 0;
}

/** Un trozo del texto que se cambia por otro. */
interface Splice {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** Textos que YAML leería como otra cosa. */
const RESERVED = /^(?:true|false|null|yes|no|on|off)$/i;
const PLAIN = /^\p{L}(?:(?:[\p{L}\p{N} _.,()/+-]|:(?! ))*[\p{L}\p{N}_.)])?$/u;

/** Un texto en una línea: tal cual si no hay duda de cómo se lee, o entre comillas (JSON vale en YAML). */
function scalar(value: string, inFlow: boolean): string {
  const plain = PLAIN.test(value) && !RESERVED.test(value) && !(inFlow && value.includes(","));
  return plain ? value : JSON.stringify(value);
}

/** Un elemento nuevo en varias líneas: un id suelto (`hide`) o una pieza. */
function blockItem(key: "nodes" | "hide", indent: string, item: Fields): string[] {
  if (key === "hide") return [`${indent}- ${scalar(item.id ?? "", false)}`];
  return Object.entries(item).map(
    ([name, value], index) =>
      `${indent}${index === 0 ? "- " : "  "}${name}: ${scalar(value, false)}`,
  );
}

/** Lo mismo, en una lista escrita en una línea. */
function flowItem(key: "nodes" | "hide", item: Fields): string {
  if (key === "hide") return scalar(item.id ?? "", true);
  const fields = Object.entries(item).map(([name, value]) => `${name}: ${scalar(value, true)}`);
  return `{ ${fields.join(", ")} }`;
}

/** El valor de una clave, con su posición en el texto. */
function valueOf(map: YAMLMap, key: string): unknown {
  return map.items.find((pair) => isScalar(pair.key) && pair.key.value === key)?.value;
}

/** Posición de un elemento: dónde empieza y dónde acaba, sin los comentarios que le siguen. */
function spanOf(node: unknown): { from: number; to: number } | undefined {
  const range = isNode(node) ? node.range : undefined;
  return range ? { from: range[0], to: range[1] } : undefined;
}

class Editor {
  readonly #source: string;
  readonly #eol: string;
  readonly #root: YAMLMap;
  readonly #splices: Splice[] = [];

  constructor(source: string, root: YAMLMap) {
    this.#source = source;
    this.#eol = source.includes("\r\n") ? "\r\n" : "\n";
    this.#root = root;
  }

  /** Dónde escribir una línea nueva tras lo que acaba en `at`. */
  #afterLine(at: number): number {
    if (this.#source[at - 1] === "\n") return at;
    const end = this.#source.indexOf("\n", at);
    return end === -1 ? this.#source.length : end + 1;
  }

  #insertLines(at: number, lines: readonly string[]) {
    const from = this.#afterLine(at);
    const before = from > 0 && this.#source[from - 1] !== "\n" ? this.#eol : "";
    const text = before + lines.map((line) => line + this.#eol).join("");
    this.#splices.push({ from, to: from, text });
  }

  #indentAt(at: number): string {
    return " ".repeat(at - (this.#source.lastIndexOf("\n", at - 1) + 1));
  }

  /** Cambia o añade campos de una pieza que ya está en el archivo. Falso si no se puede. */
  #update(entry: YAMLMap, fields: Fields): boolean {
    const inFlow = entry.flow === true;
    const id = spanOf(valueOf(entry, "id"));
    const start = spanOf(entry);
    if (id === undefined || start === undefined) return false;
    const added: [string, string][] = [];
    for (const [key, value] of Object.entries(fields)) {
      const current = valueOf(entry, key);
      const span = spanOf(current);
      if (current === undefined) added.push([key, value]);
      else if (isScalar(current) && span !== undefined) {
        // Un texto de varias líneas (`|` o `>`) acaba con su salto de línea.
        const end = this.#source.slice(span.from, span.to).endsWith("\n") ? this.#eol : "";
        this.#splices.push({ ...span, text: scalar(value, inFlow) + end });
      } else return false;
    }
    if (added.length === 0) return true;
    if (inFlow) {
      const text = added.map(([key, value]) => `, ${key}: ${scalar(value, true)}`).join("");
      this.#splices.push({ from: id.to, to: id.to, text });
    } else {
      const indent = this.#indentAt(start.from);
      this.#insertLines(
        id.to,
        added.map(([key, value]) => `${indent}${key}: ${scalar(value, false)}`),
      );
    }
    return true;
  }

  /** Añade elementos al final de una lista de arriba, o la crea al final del archivo. */
  #append(key: "nodes" | "hide", items: readonly Fields[]): boolean {
    if (items.length === 0) return true;
    const list = valueOf(this.#root, key);
    if (list === undefined) {
      this.#insertLines(this.#source.length, [
        "",
        `${key}:`,
        ...items.flatMap((item) => blockItem(key, "  ", item)),
      ]);
      return true;
    }
    const span = spanOf(list);
    if (!isSeq(list) || span === undefined) return false;
    const last = spanOf(list.items.at(-1));
    if (list.flow === true) {
      const text = items.map((item) => flowItem(key, item)).join(", ");
      const at = last?.to ?? span.from + 1;
      this.#splices.push({ from: at, to: at, text: last === undefined ? text : `, ${text}` });
      return true;
    }
    if (last === undefined) return false;
    const indent = this.#indentAt(span.from);
    this.#insertLines(
      last.to,
      items.flatMap((item) => blockItem(key, indent, item)),
    );
    return true;
  }

  apply(edits: readonly MapEdit[]): string | undefined {
    const nodes = valueOf(this.#root, "nodes");
    const entries = isSeq(nodes) ? nodes.items.filter(isMap) : [];
    const added: Fields[] = [];
    for (const edit of edits) {
      if ("hide" in edit) continue;
      // Si la pieza se repite, la última es la que vale.
      const entry = entries.findLast((item) => item.get("id") === edit.id);
      const fields = textFields(edit);
      if (entry === undefined) added.push({ id: edit.id, ...fields });
      else if (!this.#update(entry, fields)) return undefined;
    }
    const list = valueOf(this.#root, "hide");
    const hidden = new Set(
      isSeq(list) ? list.items.map((item) => isScalar(item) && item.value) : [],
    );
    const hide = edits.filter((edit) => "hide" in edit && !hidden.has(edit.id));
    if (!this.#append("nodes", added)) return undefined;
    if (
      !this.#append(
        "hide",
        hide.map((edit) => ({ id: edit.id })),
      )
    )
      return undefined;
    return this.#result();
  }

  #result(): string {
    let text = "";
    let at = 0;
    for (const splice of this.#splices.toSorted((a, b) => a.from - b.from)) {
      text += this.#source.slice(at, splice.from) + splice.text;
      at = splice.to;
    }
    return text + this.#source.slice(at);
  }
}

/** Cómo tiene que quedar el archivo al leerlo: lo de antes más los cambios, y nada más. */
function expected(before: ValidOverride, edits: readonly MapEdit[]): Omit<ValidOverride, "ok"> {
  const nodes = new Map(before.nodes.map((node) => [node.id, node]));
  const hide = new Set(before.hide);
  for (const edit of edits) {
    if ("hide" in edit) hide.add(edit.id);
    else nodes.set(edit.id, { ...(nodes.get(edit.id) ?? { id: edit.id }), ...textFields(edit) });
  }
  return {
    nodes: [...nodes.values()],
    edges: before.edges,
    hide: [...hide],
    problems: before.problems,
  };
}

/** El archivo con los cambios. `current` es el de ahora, si existe. */
export function editOverride(current: string | undefined, edits: readonly MapEdit[]): EditResult {
  if (!areValid(edits)) return invalid("invalid_edit");
  const source = current === undefined || current.trim() === "" ? `${HEADER}version: 1\n` : current;
  const before = parseOverride(source);
  if (!before.ok) return invalid("invalid_file");

  // `parseOverride` ya comprobó que es YAML válido.
  const root = parseDocument(source, YAML_PARSE_OPTIONS).contents;
  const text = isMap(root) ? new Editor(source, root).apply(edits) : undefined;
  if (text === undefined) return invalid("invalid_file");

  const after = parseOverride(text);
  if (!after.ok) return invalid("invalid_file");
  const { ok: _ok, ...result } = after;
  return isDeepStrictEqual(result, expected(before, edits))
    ? { ok: true, text }
    : invalid("invalid_file");
}
