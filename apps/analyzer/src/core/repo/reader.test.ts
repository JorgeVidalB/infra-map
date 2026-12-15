import { execFile } from "node:child_process";
import { mkdir, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, writeFiles, type TempRepo } from "../../test/fixtures.ts";
import { Diagnostics } from "../diagnostics.ts";
import { resolveLimits, type Limits } from "../limits.ts";
import { RepoAccessError, RepoReader } from "./reader.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

async function openRepo(limits: Partial<Limits> = {}, signal = new AbortController().signal) {
  const diagnostics = new Diagnostics();
  const reader = await RepoReader.open(repo!.root, {
    limits: resolveLimits(limits),
    signal,
    diagnostics,
  });
  return { reader, diagnostics, codes: () => diagnostics.list().map((w) => w.code) };
}

describe("RepoReader: índice", () => {
  it("indexa archivos ordenados y salta carpetas ignoradas", async () => {
    repo = await makeRepo({
      "package.json": "{}",
      "apps/web/package.json": "{}",
      "apps/api/main.py": "",
      "node_modules/x/index.js": "",
      ".git/HEAD": "ref: refs/heads/main",
      ".github/workflows/ci.yml": "",
    });
    const { reader } = await openRepo();
    expect(reader.files().map((f) => f.path)).toEqual([
      ".github/workflows/ci.yml",
      "apps/api/main.py",
      "apps/web/package.json",
      "package.json",
    ]);
    expect(reader.filesNamed("package.json").map((f) => f.dir)).toEqual(["apps/web", ""]);
    expect(reader.listDir("apps/web").map((f) => f.name)).toEqual(["package.json"]);
    expect(reader.directories()).toContain("apps/web");
    expect(reader.truncated).toBe(false);
  });

  it("falla con RepoAccessError si la raíz no existe o no es una carpeta", async () => {
    repo = await makeRepo({ "archivo.txt": "x" });
    const options = {
      limits: resolveLimits(),
      signal: new AbortController().signal,
      diagnostics: new Diagnostics(),
    };
    await expect(RepoReader.open(path.join(repo.root, "nada"), options)).rejects.toThrow(
      RepoAccessError,
    );
    await expect(RepoReader.open(path.join(repo.root, "archivo.txt"), options)).rejects.toThrow(
      RepoAccessError,
    );
  });

  it("corta el índice al llegar a maxFiles", async () => {
    repo = await makeRepo({ "a.txt": "", "b.txt": "", "c.txt": "" });
    const { reader, codes } = await openRepo({ maxFiles: 2 });
    expect(reader.files()).toHaveLength(2);
    expect(reader.truncated).toBe(true);
    expect(codes()).toContain("max-files");
  });

  it("no baja más allá de maxDepth", async () => {
    repo = await makeRepo({ "a/b/c/profundo.txt": "", "a/arriba.txt": "" });
    const { reader, codes } = await openRepo({ maxDepth: 2 });
    expect(reader.has("a/arriba.txt")).toBe(true);
    expect(reader.has("a/b/c/profundo.txt")).toBe(false);
    expect(reader.truncated).toBe(true);
    expect(codes()).toContain("max-depth");
  });

  it("deja de indexar si el análisis ya se canceló", async () => {
    repo = await makeRepo({ "a.txt": "" });
    const controller = new AbortController();
    controller.abort();
    const { reader } = await openRepo({}, controller.signal);
    expect(reader.files()).toHaveLength(0);
    expect(reader.truncated).toBe(true);
  });
});

describe("RepoReader: symlinks (ADR-009)", () => {
  it("no sigue symlinks a archivos ni carpetas de fuera de la raíz", async () => {
    repo = await makeRepo({ "normal.txt": "ok" });
    await writeFiles(repo.outside, { "secreto.txt": "fuera", "dir/otro.txt": "fuera" });
    await symlink(path.join(repo.outside, "secreto.txt"), path.join(repo.root, "enlace.txt"));
    await symlink(path.join(repo.outside, "dir"), path.join(repo.root, "enlace-dir"));
    const { reader, diagnostics } = await openRepo();

    expect(reader.files().map((f) => f.path)).toEqual(["normal.txt"]);
    expect(await reader.readText("enlace.txt")).toEqual({ ok: false, reason: "not-indexed" });
    const skipped = diagnostics.list().filter((w) => w.code === "symlink-skipped");
    expect(skipped.map((w) => w.path).toSorted()).toEqual(["enlace-dir", "enlace.txt"]);
  });

  it("tampoco sigue symlinks internos ni se cuelga con bucles", async () => {
    repo = await makeRepo({ "a/real.txt": "x" });
    await symlink(path.join(repo.root, "a"), path.join(repo.root, "a/bucle"));
    await symlink(path.join(repo.root, "a/real.txt"), path.join(repo.root, "copia.txt"));
    const { reader } = await openRepo();
    expect(reader.files().map((f) => f.path)).toEqual(["a/real.txt"]);
  });

  it("no lee si una carpeta se cambió por un symlink después de indexar", async () => {
    repo = await makeRepo({ "sub/config.txt": "dentro" });
    await writeFiles(repo.outside, { "config.txt": "fuera" });
    const { reader, codes } = await openRepo();
    await rename(path.join(repo.root, "sub"), path.join(repo.root, "sub-movida"));
    await symlink(repo.outside, path.join(repo.root, "sub"));

    expect(await reader.readText("sub/config.txt")).toEqual({ ok: false, reason: "error" });
    expect(codes()).toContain("symlink-skipped");
  });

  it("no lee si el archivo se cambió por un symlink después de indexar (O_NOFOLLOW)", async () => {
    repo = await makeRepo({ "config.txt": "dentro" });
    await writeFiles(repo.outside, { "config.txt": "fuera" });
    const { reader, codes } = await openRepo();
    await rename(path.join(repo.root, "config.txt"), path.join(repo.root, "movido.txt"));
    await symlink(path.join(repo.outside, "config.txt"), path.join(repo.root, "config.txt"));

    const result = await reader.readText("config.txt");
    expect(result.ok).toBe(false);
    expect(codes()).toContain("read-failed");
  });
});

describe("RepoReader: lectura", () => {
  it("lee texto UTF-8 sin BOM", async () => {
    repo = await makeRepo({ "a.json": '﻿{"á": 1}' });
    const { reader } = await openRepo();
    expect(await reader.readText("a.json")).toEqual({ ok: true, text: '{"á": 1}' });
  });

  it("solo lee archivos indexados: rechaza rutas con ..", async () => {
    repo = await makeRepo({ "a.txt": "x" });
    await writeFiles(repo.outside, { "b.txt": "fuera" });
    const { reader } = await openRepo();
    expect(await reader.readText("../fuera/b.txt")).toEqual({ ok: false, reason: "not-indexed" });
  });

  it("salta archivos más grandes que maxFileBytes sin leerlos", async () => {
    repo = await makeRepo({ "enorme.json": Buffer.alloc(2 * 1024 * 1024, 0x61), "ok.txt": "x" });
    const { reader, diagnostics } = await openRepo({ maxFileBytes: 1024 * 1024 });
    expect(await reader.readText("enorme.json")).toEqual({ ok: false, reason: "too-large" });
    expect(await reader.readText("ok.txt")).toEqual({ ok: true, text: "x" });
    expect(diagnostics.list()).toEqual([
      expect.objectContaining({ code: "file-too-large", path: "enorme.json" }),
    ]);
  });

  it("maxBytes baja el tope de una lectura, pero nunca lo sube (ADR-028)", async () => {
    repo = await makeRepo({ "a.ts": "x".repeat(100), "b.ts": "x".repeat(10) });
    const { reader, codes } = await openRepo({ maxFileBytes: 50 });
    expect(await reader.readText("b.ts", { maxBytes: 20 })).toEqual({
      ok: true,
      text: "x".repeat(10),
    });
    expect(await reader.readText("a.ts", { maxBytes: 80 })).toEqual({
      ok: false,
      reason: "too-large",
    });
    expect(await reader.readText("a.ts", { maxBytes: 1000 })).toEqual({
      ok: false,
      reason: "too-large",
    });
    expect(codes()).toEqual(["file-too-large", "file-too-large"]);
  });

  it("respeta el presupuesto total de bytes leídos", async () => {
    repo = await makeRepo({ "a.txt": "1234", "b.txt": "5678" });
    const { reader, codes } = await openRepo({ maxTotalBytes: 6 });
    expect((await reader.readText("a.txt")).ok).toBe(true);
    expect(await reader.readText("b.txt")).toEqual({ ok: false, reason: "budget" });
    expect(codes()).toContain("read-budget-exceeded");
  });

  it("lanza si el análisis se canceló", async () => {
    repo = await makeRepo({ "a.txt": "x" });
    const controller = new AbortController();
    const { reader } = await openRepo({}, controller.signal);
    controller.abort(new Error("tiempo"));
    await expect(reader.readText("a.txt")).rejects.toThrow("tiempo");
  });

  it.skipIf(process.platform === "win32")("no indexa FIFOs (abrirlos bloquearía)", async () => {
    repo = await makeRepo({ "a.txt": "x" });
    await promisify(execFile)("mkfifo", [path.join(repo.root, "tuberia")]);
    const { reader, codes } = await openRepo();
    expect(reader.has("tuberia")).toBe(false);
    expect(codes()).toContain("special-file-skipped");
  });

  it("no lee un archivo que se convirtió en carpeta", async () => {
    repo = await makeRepo({ x: "archivo" });
    const { reader } = await openRepo();
    await rename(path.join(repo.root, "x"), path.join(repo.root, "y"));
    await mkdir(path.join(repo.root, "x"));
    await writeFile(path.join(repo.root, "x", "z"), "");
    expect((await reader.readText("x")).ok).toBe(false);
  });
});
