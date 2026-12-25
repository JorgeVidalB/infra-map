import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { paxEntry, tar, tarEntry } from "../test/tar.ts";
import { extractTar, TarError } from "./tar.ts";

const LIMITS = { maxBytes: 1024 * 1024, maxEntries: 100 };

let base: string;
let root: string;

beforeEach(async () => {
  base = await mkdtemp(path.join(tmpdir(), "infra-map-tar-"));
  root = path.join(base, "repo");
  await mkdir(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

/** En trozos de tamaño raro, como llegan de la red. */
async function* chunked(data: Buffer, size = 700) {
  for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
}

const extract = (data: Buffer, limits = LIMITS) => extractTar(chunked(data), root, limits);

async function files(): Promise<string[]> {
  const entries = await readdir(base, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
    .toSorted();
}

async function failure(data: Buffer, limits = LIMITS): Promise<string> {
  try {
    await extract(data, limits);
  } catch (error) {
    return error instanceof TarError ? error.code : "otro error";
  }
  return "sin error";
}

describe("extractTar", () => {
  it("escribe los archivos sin la carpeta de GitHub", async () => {
    const big = "x".repeat(5000);
    await extract(
      tar(
        paxEntry("comment", "a".repeat(40), "g"),
        { name: "nova-web-abc/", type: "5" },
        { name: "nova-web-abc/package.json", content: "{}" },
        { name: "nova-web-abc/src/vacio.ts" },
        { name: "nova-web-abc/src/index.ts", content: big },
      ),
    );
    expect(await files()).toStrictEqual(["package.json", "src/index.ts", "src/vacio.ts"]);
    expect(await readFile(path.join(root, "src/index.ts"), "utf8")).toBe(big);
  });

  it("admite rutas largas y con acentos, solo para la entrada siguiente", async () => {
    const long = `${"carpeta/".repeat(20)}año.ts`;
    await extract(
      tar(
        paxEntry("path", `r/${long}`),
        { name: "r/cortada", content: "1" },
        { name: "r/otra.ts", content: "2" },
      ),
    );
    expect(await files()).toStrictEqual([long, "otra.ts"]);
  });

  it("no crea enlaces ni nada que no sea un archivo", async () => {
    await extract(
      tar(
        { name: "r/simbolico", type: "2", link: "/etc/passwd" },
        { name: "r/duro", type: "1", link: "r/a" },
        { name: "r/fifo", type: "6" },
        { name: "r/dispositivo", type: "3" },
        { name: "r/simbolico/dentro.txt", content: "va a una carpeta normal" },
      ),
    );
    expect(await files()).toStrictEqual(["simbolico/dentro.txt"]);
  });

  it.each(["r/../../fuera", "/etc/fuera", "r/./x", "r//x", "../fuera"])(
    "rechaza la ruta %s",
    async (name) => {
      expect(await failure(tar({ name, content: "x" }))).toBe("malformed");
      expect(await failure(tar(paxEntry("path", name), { name: "r/x" }))).toBe("malformed");
      expect(await files()).toStrictEqual([]);
    },
  );

  it("no escribe dos veces el mismo archivo ni falla con un nombre imposible", async () => {
    await extract(
      tar(
        { name: "r/a", content: "primero" },
        { name: "r/a", content: "segundo" },
        { name: "r/a/dentro", content: "a ya es un archivo" },
        paxEntry("path", `r/${"n".repeat(300)}`),
        { name: "r/largo", content: "x" },
        { name: "r/z", content: "sigue" },
      ),
    );
    expect(await files()).toStrictEqual(["a", "z"]);
    expect(await readFile(path.join(root, "a"), "utf8")).toBe("primero");
  });

  it("corta por tamaño, por número de entradas y por una cabecera pax enorme", async () => {
    const data = tar({ name: "r/a", content: "x".repeat(4000) }, { name: "r/b" });
    expect(await failure(data, { ...LIMITS, maxBytes: 2048 })).toBe("too_large");
    expect(await failure(data, { ...LIMITS, maxEntries: 1 })).toBe("too_large");
    expect(await failure(tar(paxEntry("path", "a".repeat(70_000))))).toBe("too_large");
  });

  it("rechaza un archivo cortado o alterado", async () => {
    const data = tar({ name: "r/a", content: "x".repeat(4000) });
    expect(await failure(data.subarray(0, 1500))).toBe("malformed");
    expect(await failure(data.subarray(0, 100))).toBe("malformed");
    const changed = Buffer.from(data);
    changed.write("b", 2);
    expect(await failure(changed)).toBe("malformed");
    for (const content of ["9 path=a", "x", "99 a=b\n", "4 a\n"]) {
      // oxlint-disable-next-line no-await-in-loop -- comparten carpeta
      expect(await failure(tar(tarEntry({ name: "pax", type: "x", content })))).toBe("malformed");
    }
  });
});
