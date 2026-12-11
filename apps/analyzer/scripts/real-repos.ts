/**
 * Regenera las fixtures de repos reales (tarea 3.7, ADR-018).
 *
 *   pnpm --filter @infra-map/analyzer real-repos [nombre…]
 *
 * Para cada repo de `src/test/real-repos/sources.json`:
 * 1. Descarga el tarball del commit fijado a `.tools/real/<nombre>/` (sin `git`: ADR-012) y
 *    comprueba su SHA-256. Si ya está descargado y coincide, lo reutiliza.
 * 2. Lo extrae con `tar` en una carpeta propia. Nunca se ejecuta nada del repo (ADR-009).
 * 3. Lee los archivos con `RepoReader` (límites, sin symlinks) y guarda los que leen los
 *    detectores en `<nombre>.files.json`, reducidos (`fixtureKind`). Añade `.keep` en las
 *    carpetas de hasta 2 niveles, para que existan los contextos de `build` de compose.
 * 4. Analiza el repo completo y el reducido y falla si los grafos no son idénticos.
 *
 * Los snapshots (`<nombre>.graph.json`) los escribe el test: `vitest run -u`.
 * Al terminar, `.tools/real/` se puede borrar.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { analyze } from "../src/core/analyze.ts";
import { Diagnostics } from "../src/core/diagnostics.ts";
import { resolveLimits } from "../src/core/limits.ts";
import { compare, RepoReader } from "../src/core/repo/reader.ts";
import { writeFiles } from "../src/test/fixtures.ts";
import {
  fixtureKind,
  readSources,
  REAL_REPOS_DIR,
  reduceSettings,
  type RealRepoBundle,
  type RealRepoSource,
} from "../src/test/real-repos.ts";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../../..");
const WORK = path.join(ROOT, ".tools", "real");
const now = () => new Date("2026-12-10T12:00:00Z");
const LICENSE_NAMES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE.rst", "COPYING"];

async function main(): Promise<void> {
  const only = new Set(process.argv.slice(2));
  const sources = (await readSources()).filter((s) => only.size === 0 || only.has(s.name));
  for (const source of sources) {
    // oxlint-disable-next-line no-await-in-loop -- un repo detrás de otro (descargas y disco)
    await buildFixture(source);
  }
}

async function buildFixture(source: RealRepoSource): Promise<void> {
  const work = path.join(WORK, source.name);
  const tarball = path.join(work, "src.tar.gz");
  const src = path.join(work, "src");
  await mkdir(work, { recursive: true });
  await download(source, tarball);
  await rm(src, { recursive: true, force: true });
  await mkdir(src);
  await run("tar", ["-xzf", tarball, "-C", src, "--strip-components=1"]);

  const reader = await RepoReader.open(src, {
    limits: resolveLimits(),
    signal: AbortSignal.timeout(60_000),
    diagnostics: new Diagnostics(),
  });
  const files: Record<string, string> = {};
  for (const file of reader.files()) {
    const kind = fixtureKind(file.path);
    if (kind === undefined) continue;
    // oxlint-disable-next-line no-await-in-loop -- lectura en serie con el presupuesto del lector
    const read = await reader.readText(file.path);
    if (!read.ok) continue;
    files[file.path] =
      kind === "copy" ? read.text : kind === "settings" ? reduceSettings(read.text) : "";
  }
  const withFiles = new Set(Object.keys(files).map((p) => path.posix.dirname(p)));
  for (const dir of reader.directories()) {
    if (dir === "" || dir.split("/").length > 2 || withFiles.has(dir)) continue;
    files[`${dir}/.keep`] = "";
  }

  const bundle: RealRepoBundle = {
    source: {
      repo: source.repo,
      commit: source.commit,
      url: `https://github.com/${source.repo}/tree/${source.commit}`,
      license: source.license,
    },
    licenseText: await licenseText(src),
    files: Object.fromEntries(Object.entries(files).toSorted(([a], [b]) => compare(a, b))),
  };

  // El repo reducido debe dar exactamente el mismo grafo que el completo.
  const reduced = path.join(work, "reduced");
  await rm(reduced, { recursive: true, force: true });
  await mkdir(reduced);
  await writeFiles(reduced, bundle.files);
  const full = await analyze(src, { name: source.name, now });
  const small = await analyze(reduced, { name: source.name, now });
  if (JSON.stringify(full.graph) !== JSON.stringify(small.graph)) {
    throw new Error(`${source.name}: el grafo reducido no coincide con el del repo completo`);
  }

  const out = path.join(REAL_REPOS_DIR, `${source.name}.files.json`);
  await writeFile(out, `${JSON.stringify(bundle, null, 2)}\n`);
  const count = Object.keys(bundle.files).length;
  console.log(`${source.name}: ${count} archivos, ${full.graph.nodes.length} nodos, idéntico`);
}

async function download(source: RealRepoSource, file: string): Promise<void> {
  const cached = await readFile(file).catch(() => undefined);
  if (cached && sha256(cached) === source.sha256) return;
  const url = `https://codeload.github.com/${source.repo}/tar.gz/${source.commit}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${source.name}: descarga fallida (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== source.sha256) throw new Error(`${source.name}: el SHA-256 no coincide`);
  await writeFile(file, data);
}

function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

async function licenseText(src: string): Promise<string> {
  for (const name of LICENSE_NAMES) {
    // oxlint-disable-next-line no-await-in-loop -- se busca el primero que exista
    const text = await readFile(path.join(src, name), "utf8").catch(() => undefined);
    if (text !== undefined) return text;
  }
  throw new Error("no se encontró el archivo de licencia");
}

await main();
