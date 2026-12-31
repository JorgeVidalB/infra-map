/**
 * Cobertura del análisis (ADR-038): qué partes del repo no se entendieron, para que ninguna quede
 * vacía sin aviso. Función pura sobre el índice de archivos, los nodos ya ensamblados y los
 * archivos saltados: no lee nada del disco.
 *
 * - K3: el estado de cada lenguaje sale de una tabla fija (`languages.ts`).
 * - K4: los huecos se agrupan por contenedor (`nodeId`) o, fuera de ellos (o en un contenedor en
 *   la raíz), por carpeta de primer nivel, o de segundo dentro de `apps/`, `services/`…
 * - K5: los manifiestos conocidos que no se leen son huecos `unsupported-manifest`.
 * - Los tests, ejemplos, documentación y carpetas ocultas no cuentan.
 * - Al grafo solo llegan rutas del índice (ya relativas y normalizadas) sin forma de secreto, y
 *   nombres de lenguaje de la tabla.
 */
import path from "node:path";
import {
  MAX_COVERAGE_GAPS,
  MAX_COVERAGE_LANGUAGES,
  type Coverage,
  type CoverageGap,
  type CoverageReason,
  type Node,
} from "@infra-map/graph-schema";
import type { SkipKind } from "../diagnostics.ts";
import { containers, ownerOf, type Container } from "../code/scan.ts";
import { TEST_DIRS } from "../code/files.ts";
import { compare, type RepoFile } from "../repo/reader.ts";
import { hasRandomRun, looksLikeSecret } from "@infra-map/override/secrets";
import { NON_APP_DIRS } from "../workspace/workspace.ts";
import { languageOf, unreadManifest } from "./languages.ts";

/** Carpetas que agrupan apps: un hueco dentro de ellas se agrupa por su subcarpeta. */
const GROUP_DIRS: ReadonlySet<string> = new Set([
  "apps",
  "packages",
  "services",
  "libs",
  "modules",
  "cmd",
]);

/** Carpetas que no cuentan, además de las de tests (`TEST_DIRS`) y `NON_APP_DIRS`. */
const EXTRA_SKIPPED_DIRS: ReadonlySet<string> = new Set(["testdata", "spec", "__mocks__"]);

/** Nombres de archivos de tests o generados que no cuentan, en cualquier lenguaje. */
const SKIPPED_NAMES = [
  /\.(?:test|spec)\.[^.]+$/,
  /_test\.[^.]+$/,
  /^test_[^/]*\.py$/,
  /^conftest\.py$/,
  /Tests?\.(?:java|kt|cs)$/,
  /\.d\.[cm]?ts$/,
  /\.min\.[cm]?js$/,
];

export interface CoverageInput {
  /** Índice del repo, en orden de ruta. */
  files: readonly RepoFile[];
  /** Nodos ya ensamblados. */
  nodes: readonly Node[];
  /** Nombre del repo en `analysis.sources`. */
  source: string;
  /** Archivos que no se leyeron o no se analizaron (de `Diagnostics`). */
  skipped: ReadonlyMap<string, SkipKind>;
  /** `false` si el análisis se cortó por un límite o por tiempo. */
  complete: boolean;
}

/** `true` si el archivo cuenta para la cobertura (no es un test, ejemplo ni carpeta oculta). */
export function countsForCoverage(file: RepoFile): boolean {
  if (SKIPPED_NAMES.some((pattern) => pattern.test(file.name))) return false;
  if (file.dir === "") return true;
  return !file.dir
    .split("/")
    .some(
      (dir) =>
        dir.startsWith(".") ||
        TEST_DIRS.has(dir) ||
        NON_APP_DIRS.has(dir) ||
        EXTRA_SKIPPED_DIRS.has(dir),
    );
}

export function computeCoverage(input: CoverageInput): Coverage {
  const owners = containers(input.nodes, input.source);
  const languages = new Map<
    string,
    { files: number; status: Coverage["languages"][0]["status"] }
  >();
  const gaps = new Map<string, CoverageGap>();

  const addGap = (
    file: RepoFile,
    reason: CoverageReason,
    language: string | undefined,
    exactPath?: string,
  ) => {
    const group = groupOf(file.path, owners);
    const found = exactPath ?? group.path;
    // Una ruta con forma de secreto no sale, pero el hueco no se pierde: sin él, el informe daría verde.
    const gapPath = isSafePath(found) ? found : "./";
    const key = `${gapPath}\0${reason}\0${language ?? ""}`;
    const gap = gaps.get(key);
    if (gap) {
      gap.files++;
      return;
    }
    gaps.set(key, {
      repo: input.source,
      path: gapPath,
      reason,
      ...(language === undefined ? {} : { language }),
      files: 1,
      ...(group.nodeId === undefined ? {} : { nodeId: group.nodeId }),
    });
  };

  for (const file of input.files) {
    if (!countsForCoverage(file)) continue;
    const manifest = unreadManifest(file.name);
    if (manifest !== undefined) addGap(file, "unsupported-manifest", manifest, file.path);

    const skip = input.skipped.get(file.path);
    const language = languageOf(file.path);
    if (skip !== undefined) addGap(file, skip, language?.name);
    if (language === undefined) continue;

    const entry = languages.get(language.name);
    if (entry) entry.files++;
    else languages.set(language.name, { files: 1, status: language.status });

    if (skip !== undefined || language.gaps === false) continue;
    if (language.status === "unsupported") {
      addGap(file, "unsupported-language", language.name);
    } else if (language.status === "analyzed" && ownerOf(file.path, owners) === undefined) {
      addGap(file, "no-owner", language.name);
    }
  }

  return {
    complete: input.complete,
    languages: [...languages]
      .map(([name, { files, status }]) => ({ name, files, status }))
      .toSorted((a, b) => b.files - a.files || compare(a.name, b.name))
      .slice(0, MAX_COVERAGE_LANGUAGES),
    gaps: [...gaps.values()]
      .toSorted(
        (a, b) =>
          compare(a.path, b.path) ||
          compare(a.reason, b.reason) ||
          compare(a.language ?? "", b.language ?? ""),
      )
      .slice(0, MAX_COVERAGE_GAPS),
  };
}

/**
 * Grupo de un archivo (K4): la carpeta de su contenedor, o, fuera de ellos o en un contenedor en
 * la raíz, su carpeta de primer nivel (de segundo dentro de `GROUP_DIRS`). En la raíz, `./`.
 */
function groupOf(
  filePath: string,
  owners: readonly Container[],
): { path: string; nodeId?: string } {
  const owner = owners.find((c) => filePath.startsWith(c.prefix));
  if (owner && owner.prefix !== "") return { path: owner.prefix, nodeId: owner.id };
  const dirs = path.posix.dirname(filePath).split("/");
  const nodeId = owner === undefined ? {} : { nodeId: owner.id };
  if (dirs[0] === ".") return { path: "./", ...nodeId };
  const depth = GROUP_DIRS.has(dirs[0]!) && dirs.length > 1 ? 2 : 1;
  return { path: `${dirs.slice(0, depth).join("/")}/`, ...nodeId };
}

/** Una ruta del repo llega al grafo solo si no tiene forma de secreto (ADR-009). */
function isSafePath(text: string): boolean {
  return text.length <= 1000 && !looksLikeSecret(text) && !hasRandomRun(text);
}

const REASON_TEXT: Readonly<Record<CoverageReason, string>> = {
  "unsupported-language": "lenguaje sin soporte",
  "unsupported-manifest": "manifiesto que no se lee",
  "no-owner": "código fuera de toda app",
  limit: "no se leyó por un límite",
  skipped: "no se pudo leer o analizar",
};

/** Huecos que muestra la CLI; el resto solo se cuenta. */
const SUMMARY_GAPS = 20;

/**
 * Resumen de la cobertura para la CLI (K7): una línea por hueco, de más a menos archivos. Las
 * rutas vienen del índice y ya pasaron el filtro de secretos.
 */
export function coverageSummary(coverage: Coverage): string[] {
  if (coverage.gaps.length === 0) {
    // Un lenguaje que no se lee a fondo no deja hueco, pero tampoco se entendió (ADR-070).
    const shallow = coverage.languages.filter(({ status }) => status !== "analyzed");
    const text =
      shallow.length === 0
        ? "todo entendido"
        : `no se analiza a fondo ${shallow.map(({ name }) => name).join(", ")}`;
    return [`cobertura: ${text}${coverage.complete ? "" : " (análisis parcial)"}`];
  }
  const gaps = coverage.gaps.toSorted(
    (a, b) => b.files - a.files || compare(a.path, b.path) || compare(a.reason, b.reason),
  );
  const lines = [
    `cobertura: ${coverage.gaps.length} partes sin entender${coverage.complete ? "" : " (análisis parcial)"}`,
  ];
  for (const gap of gaps.slice(0, SUMMARY_GAPS)) {
    const language = gap.language === undefined ? "" : `${gap.language}, `;
    lines.push(`  ${gap.path}: ${REASON_TEXT[gap.reason]} (${language}${gap.files} archivos)`);
  }
  if (gaps.length > SUMMARY_GAPS) lines.push(`  … y ${gaps.length - SUMMARY_GAPS} más`);
  return lines;
}
