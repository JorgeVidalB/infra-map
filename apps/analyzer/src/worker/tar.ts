/**
 * Lector de `tar` para las descargas de GitHub (ADR-056, J8). El archivo es entrada no confiable:
 * solo se escriben archivos normales, siempre nuevos y dentro de la carpeta; los enlaces y lo demás
 * se saltan. No admite todo el formato, solo lo que produce `git archive` (ustar con cabeceras pax).
 */
import { mkdir, open } from "node:fs/promises";
import path from "node:path";

export interface TarLimits {
  /** Bytes máximos ya descomprimidos, con cabeceras. */
  maxBytes: number;
  /** Entradas máximas, de cualquier tipo. */
  maxEntries: number;
}

export class TarError extends Error {
  override name = "TarError";
  readonly code: "malformed" | "too_large";

  constructor(code: TarError["code"]) {
    super(code);
    this.code = code;
  }
}

const BLOCK = 512;
/** Una cabecera pax solo lleva unas pocas claves cortas. */
const MAX_PAX_BYTES = 64 * 1024;
const FILE_TYPES = new Set(["0", "\0"]);
/** Errores de un nombre que este disco no admite: repetido sin mayúsculas, o demasiado largo. */
const SKIPPED_ERRORS = new Set(["EEXIST", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL", "EILSEQ"]);

/** Lee un flujo por tamaños exactos y cuenta los bytes. */
class ByteSource {
  readonly #chunks: AsyncIterator<Uint8Array>;
  readonly #maxBytes: number;
  #rest: Uint8Array = new Uint8Array();
  #total = 0;

  constructor(stream: AsyncIterable<Uint8Array>, maxBytes: number) {
    this.#chunks = stream[Symbol.asyncIterator]();
    this.#maxBytes = maxBytes;
  }

  /** Los siguientes `size` bytes, en trozos. Falla si el flujo acaba antes. */
  async *take(size: number): AsyncGenerator<Uint8Array> {
    let left = size;
    while (left > 0) {
      if (this.#rest.length === 0) {
        // oxlint-disable-next-line no-await-in-loop -- un flujo se lee en orden
        const next = await this.#chunks.next();
        if (next.done === true) throw new TarError("malformed");
        this.#rest = next.value;
        this.#total += next.value.length;
        if (this.#total > this.#maxBytes) throw new TarError("too_large");
        continue;
      }
      const chunk = this.#rest.subarray(0, left);
      this.#rest = this.#rest.subarray(chunk.length);
      left -= chunk.length;
      yield chunk;
    }
  }

  async read(size: number): Promise<Buffer> {
    const chunks: Uint8Array[] = [];
    for await (const chunk of this.take(size)) chunks.push(chunk);
    return Buffer.concat(chunks);
  }

  async skip(size: number): Promise<void> {
    for await (const chunk of this.take(size)) void chunk;
  }
}

interface Header {
  name: string;
  type: string;
  size: number;
}

function octal(field: Buffer): number {
  const digits = field
    .toString("latin1")
    .replace(/[\0 ]+$/, "")
    .trimStart();
  if (!/^[0-7]{1,12}$/.test(digits)) throw new TarError("malformed");
  return Number.parseInt(digits, 8);
}

function text(field: Buffer): string {
  const end = field.indexOf(0);
  return field.toString("utf8", 0, end === -1 ? field.length : end);
}

/** La cabecera de un bloque, o `undefined` si es el bloque vacío del final. */
function parseHeader(block: Buffer): Header | undefined {
  if (block.every((byte) => byte === 0)) return undefined;
  // La suma se calcula con su propio campo lleno de espacios.
  const sum = block.reduce((total, byte, i) => total + (i >= 148 && i < 156 ? 32 : byte), 0);
  if (sum !== octal(block.subarray(148, 156))) throw new TarError("malformed");
  const prefix =
    block.toString("latin1", 257, 262) === "ustar" ? text(block.subarray(345, 500)) : "";
  const name = text(block.subarray(0, 100));
  return {
    name: prefix === "" ? name : `${prefix}/${name}`,
    type: block.toString("latin1", 156, 157),
    size: octal(block.subarray(124, 136)),
  };
}

/** Los registros `<largo> <clave>=<valor>\n` de una cabecera pax. */
function parsePax(data: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let at = 0;
  while (at < data.length) {
    const space = data.indexOf(0x20, at);
    const digits = space === -1 ? "" : data.toString("latin1", at, space);
    const length = /^[1-9][0-9]{0,5}$/.test(digits) ? Number(digits) : 0;
    const end = at + length;
    if (end <= space || end > data.length || data[end - 1] !== 0x0a)
      throw new TarError("malformed");
    const record = data.toString("utf8", space + 1, end - 1);
    const equals = record.indexOf("=");
    if (equals < 1) throw new TarError("malformed");
    records.set(record.slice(0, equals), record.slice(equals + 1));
    at = end;
  }
  return records;
}

function withPax(header: Header, pax: Map<string, string>): Header {
  const size = pax.get("size");
  if (size !== undefined && !/^[0-9]{1,15}$/.test(size)) throw new TarError("malformed");
  return {
    ...header,
    name: pax.get("path") ?? header.name,
    size: size === undefined ? header.size : Number(size),
  };
}

/**
 * La ruta dentro del repositorio: GitHub lo mete todo en una carpeta (`dueño-repo-commit/`), que se
 * quita. Una ruta que intenta salir invalida el archivo entero: `git` no puede producirla.
 */
function insidePath(name: string): string[] | undefined {
  const parts = name.split("/");
  const unsafe = parts.some((part) => part === "" || part === "." || part === "..");
  if (unsafe || name.includes("\0")) throw new TarError("malformed");
  return parts.length < 2 ? undefined : parts.slice(1);
}

async function writeNew(file: string, chunks: AsyncIterable<Uint8Array>): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    // `wx`: nunca escribe sobre algo que ya existe.
    handle = await open(file, "wx", 0o600);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    if (!SKIPPED_ERRORS.has(code)) throw error;
  }
  try {
    // Aunque no se escriba, hay que pasar por su contenido para llegar a la entrada siguiente.
    for await (const chunk of chunks) await handle?.writeFile(chunk);
  } finally {
    await handle?.close();
  }
}

/** Extrae los archivos normales de `stream` en `root`, que tiene que existir y estar vacía. */
export async function extractTar(
  stream: AsyncIterable<Uint8Array>,
  root: string,
  { maxBytes, maxEntries }: TarLimits,
): Promise<void> {
  const source = new ByteSource(stream, maxBytes);
  let pax = new Map<string, string>();
  let entries = 0;
  // oxlint-disable no-await-in-loop -- las entradas de un flujo van en orden
  while (true) {
    const raw = parseHeader(await source.read(BLOCK));
    if (raw === undefined) return;
    entries += 1;
    if (entries > maxEntries) throw new TarError("too_large");
    const isPax = raw.type === "x" || raw.type === "g";
    const header = isPax ? raw : withPax(raw, pax);
    if (header.size > (isPax ? MAX_PAX_BYTES : maxBytes)) throw new TarError("too_large");
    if (raw.type === "x") {
      pax = parsePax(await source.read(header.size));
    } else {
      // Las globales (`g`) solo llevan el commit: se saltan.
      if (raw.type !== "g") pax = new Map();
      const inside = FILE_TYPES.has(raw.type) ? insidePath(header.name) : undefined;
      if (inside === undefined) await source.skip(header.size);
      else await writeNew(path.join(root, ...inside), source.take(header.size));
    }
    await source.skip((BLOCK - (header.size % BLOCK)) % BLOCK);
  }
  // oxlint-enable no-await-in-loop
}
