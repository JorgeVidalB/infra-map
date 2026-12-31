import type { Node } from "@infra-map/graph-schema";
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { codeLanguage } from "../code/files.ts";
import type { SkipKind } from "../diagnostics.ts";
import type { RepoFile } from "../repo/reader.ts";
import { computeCoverage, countsForCoverage, coverageSummary } from "./coverage.ts";
import { languageOf, unreadManifest } from "./languages.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-17T12:00:00Z");

function file(filePath: string): RepoFile {
  const slash = filePath.lastIndexOf("/");
  return {
    path: filePath,
    name: filePath.slice(slash + 1),
    dir: slash === -1 ? "" : filePath.slice(0, slash),
  };
}

function container(id: string, dir: string): Node {
  return {
    id,
    level: 2,
    kind: "backend",
    name: id,
    location: { repo: "r", path: dir },
  };
}

function coverageOf(
  paths: string[],
  nodes: Node[] = [],
  skipped: ReadonlyMap<string, SkipKind> = new Map(),
) {
  return computeCoverage({
    files: paths.map(file),
    nodes,
    source: "r",
    skipped,
    complete: true,
  });
}

/**
 * Repo sintético con la forma de un proyecto real de varios stacks (K8): back en Go, web en
 * React, landing en Astro, Terraform y migraciones SQL. Todo el contenido es inventado.
 */
const MULTI_STACK: Record<string, string> = {
  "api/go.mod": "module example.com/api\n\ngo 1.23\n",
  "api/main.go": "package main\n\nfunc main() {}\n",
  "api/internal/users/handler.go": "package users\n",
  "api/internal/users/handler_test.go": "package users\n",
  "api/migrations/0001_init.sql": "create table users (id int);\n",
  "api/queries/informe.sql": "select 1;\n",
  "web/package.json": JSON.stringify({
    name: "web",
    dependencies: { react: "19.0.0" },
  }),
  "web/src/main.tsx": "export const App = () => null;\n",
  "landing/package.json": JSON.stringify({
    name: "landing",
    dependencies: { astro: "5.0.0" },
  }),
  "landing/src/pages/index.astro": "---\n---\n<h1>Hola</h1>\n",
  "infra/main.tf": 'resource "aws_s3_bucket" "fotos" {}\n',
  "scripts/deploy.sh": "#!/bin/sh\necho ok\n",
};

describe("computeCoverage", () => {
  it("cuenta lenguajes con su estado, de más a menos archivos", () => {
    const coverage = coverageOf(["a.go", "b.go", "c.ts", "README.md", "d.py"]);
    expect(coverage.languages).toEqual([
      { name: "Go", files: 2, status: "analyzed" },
      { name: "Python", files: 1, status: "analyzed" },
      { name: "TypeScript", files: 1, status: "analyzed" },
    ]);
  });

  it("agrupa el código sin soporte por su contenedor", () => {
    const coverage = coverageOf(
      ["apps/web/src/App.vue", "apps/web/src/Other.vue"],
      [container("app:apps/web", "apps/web/")],
    );
    expect(coverage.gaps).toEqual([
      {
        repo: "r",
        path: "apps/web/",
        reason: "unsupported-language",
        language: "Vue",
        files: 2,
        nodeId: "app:apps/web",
      },
    ]);
  });

  it("fuera de los contenedores agrupa por carpeta de primer nivel, o de segundo en apps/", () => {
    const coverage = coverageOf([
      "api/main.go",
      "api/x/y.go",
      "services/pay/Main.swift",
      "tool.py",
    ]);
    expect(coverage.gaps.map((g) => [g.path, g.reason, g.language, g.files])).toEqual([
      ["./", "no-owner", "Python", 1],
      ["api/", "no-owner", "Go", 2],
      ["services/pay/", "unsupported-language", "Swift", 1],
    ]);
  });

  it("en un contenedor en la raíz agrupa por carpeta y conserva el nodo", () => {
    const coverage = coverageOf(["api/Main.swift"], [container("app", "./")]);
    expect(coverage.gaps).toEqual([
      {
        repo: "r",
        path: "api/",
        reason: "unsupported-language",
        language: "Swift",
        files: 1,
        nodeId: "app",
      },
    ]);
  });

  it("no da huecos del código con soporte dentro de un contenedor", () => {
    const coverage = coverageOf(["web/src/main.ts"], [container("app:web", "web/")]);
    expect(coverage.gaps).toEqual([]);
  });

  it("marca los manifiestos conocidos que no se leen, con su ruta exacta", () => {
    const coverage = coverageOf(["svc/app.fsproj", "svc/pubspec.yaml"]);
    expect(coverage.gaps.map((g) => [g.path, g.reason, g.language])).toEqual([
      ["svc/app.fsproj", "unsupported-manifest", "F#"],
      ["svc/pubspec.yaml", "unsupported-manifest", "Dart"],
    ]);
  });

  it("convierte los archivos saltados en huecos skipped o limit", () => {
    const skipped = new Map<string, SkipKind>([
      ["web/big.ts", "skipped"],
      ["web/late.ts", "limit"],
    ]);
    const coverage = coverageOf(
      ["web/big.ts", "web/late.ts", "web/ok.ts"],
      [container("app:web", "web/")],
      skipped,
    );
    expect(coverage.gaps.map((g) => [g.path, g.reason, g.files])).toEqual([
      ["web/", "limit", 1],
      ["web/", "skipped", 1],
    ]);
  });

  it("no cuenta tests, ejemplos, documentación ni carpetas ocultas", () => {
    const coverage = coverageOf([
      "api/main_test.go",
      "web/src/a.test.ts",
      "tests/e2e.py",
      "docs/x.go",
      "examples/y.rb",
      ".github/scripts/z.py",
      "api/testdata/w.go",
      "web/types.d.ts",
    ]);
    expect(coverage).toEqual({ complete: true, languages: [], gaps: [] });
  });

  it("lista Shell pero no le da huecos", () => {
    const coverage = coverageOf(["scripts/deploy.sh"]);
    expect(coverage.languages).toEqual([{ name: "Shell", files: 1, status: "unsupported" }]);
    expect(coverage.gaps).toEqual([]);
  });

  it("no enseña una ruta con forma de secreto, pero cuenta el hueco (ADR-067)", () => {
    const coverage = coverageOf(["a1b2c3d4e5f6a7b8c9d0e1f2a3b4/main.rs"]);
    expect(coverage.gaps).toMatchObject([{ path: "./", language: "Rust", files: 1 }]);
    expect(coverage.languages).toHaveLength(1);
  });

  it("es determinista sea cual sea el orden de los nodos", () => {
    const nodes = [container("b", "b/"), container("a", "a/")];
    const paths = ["a/x.rs", "b/y.rs"];
    expect(coverageOf(paths, nodes)).toEqual(coverageOf(paths, nodes.toReversed()));
  });
});

describe("tabla de lenguajes", () => {
  it("todo lo que tiene gramática se marca como analizado", () => {
    for (const ext of [
      ".js",
      ".jsx",
      ".mjs",
      ".cjs",
      ".ts",
      ".mts",
      ".cts",
      ".tsx",
      ".py",
      ".go",
    ]) {
      expect(codeLanguage(`src/a${ext}`)).toBeDefined();
      expect(languageOf(`src/a${ext}`)?.status).toBe("analyzed");
    }
  });

  it("reconoce manifiestos sin soporte por nombre y por extensión", () => {
    expect(unreadManifest("Package.swift")).toBe("Swift");
    // Desde la 6A.2 (ADR-039), `go.mod` se lee; desde la 6A.3b (ADR-044), los de PHP, Ruby y Rust;
    // desde la 6A.3c (ADR-045), los de Java, Kotlin y C#.
    expect(unreadManifest("go.mod")).toBeUndefined();
    const read = ["composer.json", "Gemfile", "Cargo.toml", "pom.xml", "build.gradle"];
    for (const name of [...read, "build.gradle.kts", "Api.csproj"]) {
      expect(unreadManifest(name)).toBeUndefined();
    }
    expect(unreadManifest("Api.fsproj")).toBe("F#");
    expect(unreadManifest("package.json")).toBeUndefined();
  });

  it("Scripts de Gradle (.kts): se leen como manifiesto, no como código (ADR-045)", () => {
    expect(languageOf("api/build.gradle.kts")?.status).toBe("manifest-only");
    expect(coverageOf(["api/build.gradle.kts"]).gaps).toEqual([]);
  });

  it("Java, Kotlin, C#, PHP, Ruby y Rust: se lee el código (ADR-046)", () => {
    for (const ext of [".java", ".kt", ".cs", ".php", ".rb", ".rs"]) {
      expect(languageOf(`src/a${ext}`)?.status).toBe("analyzed");
    }
  });

  it("countsForCoverage acepta archivos de la raíz", () => {
    expect(countsForCoverage(file("main.rs"))).toBe(true);
  });
});

describe("coverageSummary", () => {
  it("dice que todo se entendió si no hay huecos", () => {
    expect(coverageSummary({ complete: false, languages: [], gaps: [] })).toEqual([
      "cobertura: todo entendido (análisis parcial)",
    ]);
  });

  it("no dice que todo se entendió si hay SQL (ADR-070)", () => {
    const sql = { name: "SQL (migraciones)", files: 1, status: "manifest-only" } as const;
    expect(coverageSummary({ complete: true, languages: [sql], gaps: [] })).toEqual([
      "cobertura: no se analiza a fondo SQL (migraciones)",
    ]);
  });

  it("lista los huecos de más a menos archivos", () => {
    const coverage = coverageOf(["api/A.swift", "api/B.swift", "svc/app.fsproj"]);
    expect(coverageSummary(coverage)).toEqual([
      "cobertura: 2 partes sin entender",
      "  api/: lenguaje sin soporte (Swift, 2 archivos)",
      "  svc/app.fsproj: manifiesto que no se lee (F#, 1 archivos)",
    ]);
  });
});

describe("analyze con un repo de varios stacks", () => {
  it("dice qué partes no entendió", async () => {
    repo = await makeRepo(MULTI_STACK);
    const { graph } = await analyze(repo.root, { now, lenses: [] });
    expect(validateGraph(graph).ok).toBe(true);
    const { coverage } = graph;
    expect(coverage.complete).toBe(true);
    expect(coverage.languages).toEqual([
      { name: "Go", files: 2, status: "analyzed" },
      { name: "Astro", files: 1, status: "unsupported" },
      { name: "SQL", files: 1, status: "unsupported" },
      { name: "SQL (migraciones)", files: 1, status: "manifest-only" },
      { name: "Shell", files: 1, status: "unsupported" },
      { name: "Terraform", files: 1, status: "manifest-only" },
      { name: "TypeScript", files: 1, status: "analyzed" },
    ]);
    expect(coverage.gaps.map((g) => [g.path, g.reason, g.language, g.files, g.nodeId])).toEqual([
      // Desde la 6A.2 (ADR-039) el back en Go es una app: solo quedan SQL (6A.4) y Astro.
      ["api/", "unsupported-language", "SQL", 1, "app:api"],
      ["landing/", "unsupported-language", "Astro", 1, "app:landing"],
    ]);
  });
});
