/**
 * Regenera las fixtures de repos reales (tarea 3.7, ADR-018).
 *
 *   pnpm --filter @infra-map/analyzer real-repos [nombre…]
 *
 * Para cada repo de `src/test/real-repos/sources.json`:
 * 1. Descarga a memoria el tarball del commit fijado (sin `git`: ADR-012) y comprueba su
 *    SHA-256. Los campos de `sources.json` ya vienen validados (`parseSources`).
 * 2. Lo extrae con `tar` (por la entrada estándar: el tarball no se guarda) en
 *    `.tools/real/<nombre>/src`. Nunca se ejecuta nada del repo (ADR-009).
 * 3. Lee los archivos con `RepoReader` (límites, sin symlinks) y guarda los que leen los
 *    detectores en `<nombre>.files.json`, reducidos (`fixtureKind`). Del código (lentes,
 *    ADR-028) solo guarda los archivos donde hay algún hallazgo; de la configuración (lente de
 *    seguridad, ADR-029), solo las líneas de sus hallazgos. Los archivos de la lente de despliegue
 *    (ADR-031) se guardan siempre: enteros los que se leen y vacíos los que cuentan por su ruta. Las líneas con un secreto de severidad
 *    `error` se vacían siempre, y esos hallazgos no cuentan en la comparación del paso 4. Añade `.keep` en las carpetas
 *    de hasta 2 niveles, para que existan los contextos de `build` de compose.
 * 4. Analiza el repo completo y el reducido y falla si los grafos no son idénticos.
 *
 * Los snapshots (`<nombre>.graph.json`) los escribe el test: `vitest run -u`.
 * Al terminar, `.tools/real/` se puede borrar.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Finding } from "@infra-map/graph-schema";
import { analyze } from "../src/core/analyze.ts";
import { Diagnostics } from "../src/core/diagnostics.ts";
import { resolveLimits } from "../src/core/limits.ts";
import { compare, RepoReader } from "../src/core/repo/reader.ts";
import { writeFiles } from "../src/test/fixtures.ts";
import {
  fixtureKind,
  dropLines,
  keepLines,
  REAL_REPOS_DIR,
  reduceSettings,
  SOURCES,
  type FixtureKind,
  type RealRepoBundle,
  type RealRepoSource,
} from "../src/test/real-repos.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const WORK = path.join(ROOT, ".tools", "real");
const now = () => new Date("2026-12-10T12:00:00Z");
const LICENSE_NAMES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE.rst", "COPYING"];

async function main(): Promise<void> {
  const only = new Set(process.argv.slice(2));
  const sources = SOURCES.filter((s) => only.size === 0 || only.has(s.name));
  for (const source of sources) {
    // oxlint-disable-next-line no-await-in-loop -- un repo detrás de otro (descargas y disco)
    await buildFixture(source);
  }
}

async function buildFixture(source: RealRepoSource): Promise<void> {
  const work = path.join(WORK, source.name);
  const src = path.join(work, "src");
  const tarball = await download(source);
  await rm(src, { recursive: true, force: true });
  await mkdir(src, { recursive: true });
  await extract(tarball, src);

  const reader = await RepoReader.open(src, {
    limits: resolveLimits(),
    signal: AbortSignal.timeout(60_000),
    diagnostics: new Diagnostics(),
  });
  const full = await analyze(src, { name: source.name, now });
  // Un secreto con forma inequívoca no se copia nunca a este repo (ADR-029, S2): su línea se
  // vacía y el hallazgo no cuenta al comparar el grafo reducido con el completo.
  const leaks = full.graph.findings.filter(isLeak);
  const kept = full.graph.findings.filter((f) => !isLeak(f));
  const leakLines = linesByPath(leaks);
  const findingLines = linesByPath(kept);
  const files: Record<string, string> = {};
  for (const file of reader.files()) {
    const kind = fixtureKind(file.path);
    const lines = findingLines.get(file.path);
    if (kind === undefined) continue;
    if ((kind === "code" || kind === "config") && lines === undefined) continue;
    // oxlint-disable-next-line no-await-in-loop -- lectura en serie con el presupuesto del lector
    const read = await reader.readText(file.path);
    if (!read.ok) continue;
    const text = dropLines(read.text, leakLines.get(file.path) ?? new Set());
    files[file.path] = reduce(kind, text, lines ?? new Set());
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
  const small = await analyze(reduced, { name: source.name, now });
  if (JSON.stringify({ ...full.graph, findings: kept }) !== JSON.stringify(small.graph)) {
    throw new Error(`${source.name}: el grafo reducido no coincide con el del repo completo`);
  }

  const out = path.join(REAL_REPOS_DIR, `${source.name}.files.json`);
  await writeFile(out, `${JSON.stringify(bundle, null, 2)}\n`);
  const count = Object.keys(bundle.files).length;
  const code = Object.keys(bundle.files).filter((p) => fixtureKind(p) === "code").length;
  const size = Math.round(Buffer.byteLength(JSON.stringify(bundle)) / 1024);
  console.log(
    `${source.name}: ${count} archivos (${code} de código, ${size} KiB), ` +
      `${full.graph.nodes.length} nodos, ${kept.length} hallazgos, idéntico` +
      (leaks.length > 0 ? ` (${leaks.length} secretos excluidos)` : ""),
  );
}

/** Secreto con forma inequívoca: no se copia nunca a este repo (ADR-029, S2). */
function isLeak(finding: Finding): boolean {
  return finding.ruleId?.startsWith("security/secret-") === true && finding.severity === "error";
}

/** Ruta → líneas de sus hallazgos (vacío si los hallazgos no dan línea). */
function linesByPath(findings: readonly Finding[]): Map<string, Set<number>> {
  const byPath = new Map<string, Set<number>>();
  for (const { location } of findings) {
    if (location === undefined) continue;
    const lines = byPath.get(location.path) ?? new Set<number>();
    if (location.line !== undefined) lines.add(location.line);
    byPath.set(location.path, lines);
  }
  return byPath;
}

function reduce(kind: FixtureKind, text: string, lines: ReadonlySet<number>): string {
  switch (kind) {
    case "copy":
    case "code":
      return text;
    case "settings":
      return reduceSettings(text, lines);
    case "config":
    case "presence":
      return keepLines(text, lines);
    case "empty":
      return "";
  }
}

/** Tarball del commit fijado, en memoria y solo si su SHA-256 coincide con el de `sources.json`. */
async function download(source: RealRepoSource): Promise<Buffer> {
  const url = new URL(`https://codeload.github.com/${source.repo}/tar.gz/${source.commit}`);
  if (url.origin !== "https://codeload.github.com")
    throw new Error(`${source.name}: URL no válida`);
  const response = await fetch(url, { redirect: "error" });
  if (!response.ok) throw new Error(`${source.name}: descarga fallida (${response.status})`);
  const data = Buffer.from(await response.arrayBuffer());
  if (sha256(data) !== source.sha256) throw new Error(`${source.name}: el SHA-256 no coincide`);
  return data;
}

/** `tar -xz` leyendo de la entrada estándar. bsdtar y GNU tar rechazan rutas absolutas y `..`. */
function extract(tarball: Buffer, dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tar = spawn("tar", ["-xzf", "-", "-C", dir, "--strip-components=1"], {
      stdio: ["pipe", "ignore", "inherit"],
    });
    tar.on("error", reject);
    tar.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`tar terminó con código ${code}`)),
    );
    tar.stdin.end(tarball);
  });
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
