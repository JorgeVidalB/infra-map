/** Solo para tests: un `tar` con la forma de los de GitHub, y también entradas que GitHub no haría. */
export interface TarEntry {
  name: string;
  content?: string | Buffer;
  type?: string;
  link?: string;
}

const BLOCK = 512;

function padded(content: Buffer): Buffer {
  return Buffer.concat([content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK)]);
}

export function tarEntry({ name, content = "", type = "0", link = "" }: TarEntry): Buffer {
  const data = Buffer.from(content);
  const header = Buffer.alloc(BLOCK);
  header.write(name, 0, 100);
  header.write("0000644\0", 100);
  header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
  header.write("        ", 148);
  header.write(type, 156);
  header.write(link, 157, 100);
  header.write("ustar\u000000", 257);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([header, padded(data)]);
}

/** Cabecera pax para la entrada siguiente (`x`) o para todas (`g`). */
export function paxEntry(key: string, value: string, type = "x"): Buffer {
  const rest = Buffer.byteLength(` ${key}=${value}\n`);
  let length = rest + 1;
  while (String(length).length + rest !== length) length += 1;
  return tarEntry({ name: "pax", type, content: `${length} ${key}=${value}\n` });
}

export function tar(...entries: (TarEntry | Buffer)[]): Buffer {
  const blocks = entries.map((entry) => (Buffer.isBuffer(entry) ? entry : tarEntry(entry)));
  return Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]);
}
