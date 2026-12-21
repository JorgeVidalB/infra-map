/**
 * Lector XML mínimo para manifiestos (tarea 6A.3c, ADR-045, C3): `pom.xml` y `.csproj`. Sin
 * dependencias y blindado contra XML malicioso:
 *
 * - Un `<!DOCTYPE` o un `<!ENTITY` hace que el documento se rechace: sin DTD no hay entidades
 *   externas (XXE) ni expansión exponencial ("billion laughs").
 * - Solo se decodifican las cinco entidades predefinidas y las referencias numéricas; cualquier
 *   otra `&…;` queda tal cual (y no pasará la validación de nombres del lector que la use).
 * - Topes de tamaño, de profundidad y de elementos. Recorrido lineal con `indexOf`, sin
 *   expresiones regulares que puedan retroceder.
 * - Nunca lanza: un documento mal formado devuelve `undefined` (el error podría citar el
 *   contenido).
 *
 * Los prefijos de espacio de nombres se quitan (`<x:Project>` → `Project`): estos manifiestos no
 * los usan para distinguir nada.
 */

/** Tamaño máximo del texto: un `pom.xml` o un `.csproj` real ocupa unos pocos KiB. */
export const XML_MAX_BYTES = 256 * 1024;

/** Anidamiento máximo de elementos. */
const MAX_DEPTH = 64;

/** Elementos máximos por documento. */
const MAX_ELEMENTS = 20_000;

/** Atributos máximos por elemento. */
const MAX_ATTRIBUTES = 50;

/** Elemento leído: nombre local, atributos propios, hijos y texto directo (recortado). */
export interface XmlElement {
  name: string;
  attributes: ReadonlyMap<string, string>;
  children: XmlElement[];
  text: string;
}

const PREDEFINED: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  quot: '"',
};

/** Longitud máxima del nombre de una entidad (`#x10FFFF`). */
const MAX_ENTITY_LENGTH = 10;

/** Referencia numérica de carácter (`#233`, `#xE9`). */
const CHAR_REFERENCE = /^#(?:x[0-9A-Fa-f]{1,6}|[0-9]{1,7})$/;

class XmlError extends Error {}

/** El elemento raíz, o `undefined` si el documento no es XML aceptable. */
export function parseXml(text: string): XmlElement | undefined {
  if (text.length > XML_MAX_BYTES) return undefined;
  try {
    return new Parser(text).document();
  } catch (error) {
    if (error instanceof XmlError) return undefined;
    throw error;
  }
}

/** Primer hijo con ese nombre. */
export function child(element: XmlElement, name: string): XmlElement | undefined {
  return element.children.find((c) => c.name === name);
}

/** Hijos con ese nombre. */
export function childrenNamed(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter((c) => c.name === name);
}

/** Texto del primer hijo con ese nombre, o `undefined`. */
export function childText(element: XmlElement, name: string): string | undefined {
  return child(element, name)?.text;
}

class Parser {
  readonly #text: string;
  #pos = 0;
  #elements = 0;

  constructor(text: string) {
    this.#text = text;
  }

  document(): XmlElement {
    this.#misc();
    if (!this.#text.startsWith("<", this.#pos)) throw new XmlError();
    const root = this.#element(0);
    this.#misc();
    if (this.#pos !== this.#text.length) throw new XmlError();
    return root;
  }

  /** Salta espacios, comentarios, instrucciones de proceso y rechaza DTD. */
  #misc(): void {
    for (;;) {
      this.#skipSpace();
      if (this.#text.startsWith("<?", this.#pos)) this.#skipPast("?>");
      else if (this.#text.startsWith("<!--", this.#pos)) this.#skipPast("-->");
      else if (this.#text.startsWith("<!", this.#pos)) throw new XmlError(); // DOCTYPE, ENTITY
      else return;
    }
  }

  #element(depth: number): XmlElement {
    if (depth >= MAX_DEPTH || ++this.#elements > MAX_ELEMENTS) throw new XmlError();
    this.#pos++; // `<`
    const qname = this.#name();
    const attributes = new Map<string, string>();
    for (;;) {
      const spaced = this.#skipSpace();
      if (this.#text.startsWith("/>", this.#pos)) {
        this.#pos += 2;
        return { name: localName(qname), attributes, children: [], text: "" };
      }
      if (this.#text.startsWith(">", this.#pos)) {
        this.#pos++;
        break;
      }
      if (!spaced || attributes.size >= MAX_ATTRIBUTES) throw new XmlError();
      const attr = localName(this.#name());
      this.#skipSpace();
      this.#expect("=");
      this.#skipSpace();
      const value = this.#quoted();
      if (!attributes.has(attr)) attributes.set(attr, value);
    }

    const children: XmlElement[] = [];
    let text = "";
    for (;;) {
      const lt = this.#text.indexOf("<", this.#pos);
      if (lt < 0) throw new XmlError();
      text += decode(this.#text.slice(this.#pos, lt));
      this.#pos = lt;
      if (this.#text.startsWith("</", this.#pos)) {
        this.#pos += 2;
        if (this.#name() !== qname) throw new XmlError();
        this.#skipSpace();
        this.#expect(">");
        return {
          name: localName(qname),
          attributes,
          children,
          text: text.trim(),
        };
      }
      if (this.#text.startsWith("<!--", this.#pos)) this.#skipPast("-->");
      else if (this.#text.startsWith("<![CDATA[", this.#pos)) {
        const start = this.#pos + 9;
        this.#skipPast("]]>");
        text += this.#text.slice(start, this.#pos - 3);
      } else if (this.#text.startsWith("<?", this.#pos)) this.#skipPast("?>");
      else if (this.#text.startsWith("<!", this.#pos)) throw new XmlError();
      else children.push(this.#element(depth + 1));
    }
  }

  /** Nombre XML: hasta el primer espacio, `/`, `>`, `=` o comilla. */
  #name(): string {
    const start = this.#pos;
    while (this.#pos < this.#text.length && isNameChar(this.#text.charCodeAt(this.#pos))) {
      this.#pos++;
    }
    if (this.#pos === start || this.#pos - start > 200) throw new XmlError();
    return this.#text.slice(start, this.#pos);
  }

  #quoted(): string {
    const quote = this.#text[this.#pos];
    if (quote !== '"' && quote !== "'") throw new XmlError();
    const end = this.#text.indexOf(quote, this.#pos + 1);
    if (end < 0) throw new XmlError();
    const raw = this.#text.slice(this.#pos + 1, end);
    if (raw.includes("<")) throw new XmlError();
    this.#pos = end + 1;
    return decode(raw);
  }

  #expect(char: string): void {
    if (this.#text[this.#pos] !== char) throw new XmlError();
    this.#pos++;
  }

  #skipPast(marker: string): void {
    const end = this.#text.indexOf(marker, this.#pos);
    if (end < 0) throw new XmlError();
    this.#pos = end + marker.length;
  }

  /** Salta espacios; `true` si había alguno. */
  #skipSpace(): boolean {
    const start = this.#pos;
    while (this.#pos < this.#text.length && isSpace(this.#text.charCodeAt(this.#pos))) {
      this.#pos++;
    }
    return this.#pos > start;
  }
}

function isSpace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNameChar(code: number): boolean {
  return (
    !isSpace(code) &&
    code !== 0x2f && // /
    code !== 0x3e && // >
    code !== 0x3c && // <
    code !== 0x3d && // =
    code !== 0x22 && // "
    code !== 0x27 // '
  );
}

function localName(qname: string): string {
  const colon = qname.indexOf(":");
  return colon < 0 ? qname : qname.slice(colon + 1);
}

/** Decodifica las entidades predefinidas y las referencias numéricas; deja el resto igual. */
function decode(raw: string): string {
  if (!raw.includes("&")) return raw;
  let out = "";
  let pos = 0;
  for (;;) {
    const amp = raw.indexOf("&", pos);
    if (amp < 0) return out + raw.slice(pos);
    out += raw.slice(pos, amp);
    // Solo se mira una ventana corta tras `&`: buscar `;` hasta el final sería cuadrático.
    const window = raw.slice(amp + 1, amp + 1 + MAX_ENTITY_LENGTH + 1);
    const semi = window.indexOf(";");
    const value = semi > 0 ? entityValue(window.slice(0, semi)) : undefined;
    if (value === undefined) {
      out += "&";
      pos = amp + 1;
    } else {
      out += value;
      pos = amp + semi + 2;
    }
  }
}

function entityValue(entity: string): string | undefined {
  if (Object.hasOwn(PREDEFINED, entity)) return PREDEFINED[entity];
  if (!CHAR_REFERENCE.test(entity)) return undefined;
  const code = entity.startsWith("#x")
    ? Number.parseInt(entity.slice(2), 16)
    : Number.parseInt(entity.slice(1), 10);
  if (code < 0x20 || code > 0x10ffff) return undefined;
  return String.fromCodePoint(code);
}
