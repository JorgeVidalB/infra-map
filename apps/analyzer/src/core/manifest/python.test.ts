import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import {
  isDevGroup,
  isSafeProjectName,
  MAX_REQUIREMENT_LINE_LENGTH,
  MAX_REQUIREMENT_LINES,
  parsePyproject,
  parseRequirement,
  parseRequirementsTxt,
  safePythonVersion,
} from "./python.ts";

const entries = (map: ReadonlyMap<string, string | undefined>) => [...map];

describe("safePythonVersion (PEP 440, ADR-017)", () => {
  it("acepta un especificador simple", () => {
    for (const v of ["==4.2.7", "~=2.1", ">=3", "<2.0.0rc1", "!=1.5", "== 1.0", "2.0.post1"]) {
      expect(safePythonVersion(v)).toBe(v.replaceAll(" ", ""));
    }
    expect(safePythonVersion("^1.2")).toBe("^1.2");
    expect(safePythonVersion("1.2.*")).toBe("1.2.*");
  });

  it("rechaza listas, URLs y texto", () => {
    for (const v of [
      ">=1,<2",
      "latest",
      `https://${FAKE_SECRET}@x`,
      "1.0; os",
      "",
      "=".repeat(60),
    ]) {
      expect(safePythonVersion(v)).toBeUndefined();
    }
  });
});

describe("parseRequirement (PEP 508)", () => {
  it("nombre, extras, versión y marcador", () => {
    expect(parseRequirement("Django[argon2]>=4.2 ; python_version >= '3.10'")).toEqual({
      name: "Django",
      version: ">=4.2",
    });
    expect(parseRequirement("requests (==2.31.0)")).toEqual({
      name: "requests",
      version: "==2.31.0",
    });
    expect(parseRequirement("celery>=5,<6")).toEqual({ name: "celery" });
    expect(parseRequirement("flask")).toEqual({ name: "flask" });
  });

  it("de `nombre @ url` solo toma el nombre", () => {
    expect(parseRequirement(`pkg @ https://x:${FAKE_SECRET}@example.com/p.whl`)).toEqual({
      name: "pkg",
    });
  });

  it("descarta rutas, URLs, archivos y variables", () => {
    for (const line of [
      "./libs/core",
      "/abs/pkg",
      `git+https://${FAKE_SECRET}@github.com/x/y.git`,
      `https://${FAKE_SECRET}@example.com/p.tar.gz`,
      "pkg-1.0-py3-none-any.whl",
      "${PKG}",
      "-e .",
    ]) {
      expect(parseRequirement(line)).toBeUndefined();
    }
  });
});

describe("parseRequirementsTxt (G2)", () => {
  it("formato estricto: ignora opciones, -r, -e, índices, URLs y comentarios", () => {
    const text = [
      `--index-url https://user:${FAKE_SECRET}@pypi.example/simple`,
      `--extra-index-url=https://${FAKE_SECRET}@x/simple`,
      "-r base.txt",
      "-c constraints.txt",
      `-e git+https://${FAKE_SECRET}@github.com/x/y.git#egg=y`,
      "# comentario",
      "Django>=4.2  # framework",
      "psycopg2-binary==2.9.9 \\",
      "    --hash=sha256:abc",
      `sentry_sdk==1.0 --hash=sha256:${FAKE_SECRET}`,
      `git+https://${FAKE_SECRET}@github.com/x/y.git`,
      "django==5.0",
      "",
    ].join("\r\n");
    const result = parseRequirementsTxt(text);
    expect(entries(result)).toEqual([
      ["django", ">=4.2"],
      ["psycopg2-binary", "==2.9.9"],
      ["sentry-sdk", "==1.0"],
    ]);
    expect(JSON.stringify(entries(result))).not.toContain(FAKE_SECRET);
  });

  it("descarta líneas demasiado largas, también las unidas con `\\`", () => {
    const long = `a${"b".repeat(MAX_REQUIREMENT_LINE_LENGTH)}`;
    const joined = `${Array.from({ length: 200 }, () => "aaaaaaaaaa \\").join("\n")}\nzz`;
    expect(entries(parseRequirementsTxt(`${long}\nflask\n${joined}\nredis`))).toEqual([
      ["flask", undefined],
      ["redis", undefined],
    ]);
  });

  it("lee como mucho MAX_REQUIREMENT_LINES líneas y termina rápido con 1 MiB", () => {
    const lines = Array.from({ length: MAX_REQUIREMENT_LINES + 5 }, (_, i) => `p${i}`);
    expect(parseRequirementsTxt(lines.join("\n")).size).toBe(MAX_REQUIREMENT_LINES);
    const start = performance.now();
    parseRequirementsTxt(`${"a-".repeat(512 * 1024)}!`);
    parseRequirementsTxt(`a${" #".repeat(400)}\n`.repeat(2000));
    parseRequirementsTxt("\\\n".repeat(400_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("isDevGroup", () => {
  it("reconoce grupos y archivos de desarrollo", () => {
    for (const name of [
      "dev",
      "requirements-dev",
      "requirements_test",
      "local",
      "Docs",
      "typing",
    ]) {
      expect(isDevGroup(name)).toBe(true);
    }
    for (const name of ["requirements", "base", "production", "postgres", "developer-tools"]) {
      expect(isDevGroup(name)).toBe(false);
    }
  });
});

describe("parsePyproject (G3)", () => {
  it("PEP 621, extras, PEP 735 y dev-dependencies de uv", () => {
    const manifest = parsePyproject(
      [
        "[project]",
        'name = "demo-api"',
        'dependencies = ["FastAPI>=0.110", "SQLAlchemy~=2.0", 42]',
        "[project.optional-dependencies]",
        'postgres = ["asyncpg"]',
        'test = ["pytest==8.0"]',
        "[dependency-groups]",
        'lint = ["ruff", { include-group = "test" }]',
        "[tool.uv]",
        'dev-dependencies = ["mypy"]',
        "",
      ].join("\n"),
    );
    expect(manifest?.name).toBe("demo-api");
    expect(entries(manifest!.runtime)).toEqual([
      ["fastapi", ">=0.110"],
      ["sqlalchemy", "~=2.0"],
      ["asyncpg", undefined],
    ]);
    expect(entries(manifest!.dev)).toEqual([
      ["pytest", "==8.0"],
      ["ruff", undefined],
      ["mypy", undefined],
    ]);
    expect(manifest?.isProject).toBe(true);
    expect(manifest?.usesPoetry).toBe(false);
  });

  it("Poetry: dependencias, grupos y dev-dependencies; nunca git, url, path ni source", () => {
    const manifest = parsePyproject(
      [
        "[tool.poetry]",
        'name = "demo"',
        "[tool.poetry.dependencies]",
        'python = "^3.12"',
        'Django = "^5.0"',
        'celery = { version = "^5.3", extras = ["redis"] }',
        `private = { git = "https://x:${FAKE_SECRET}@github.com/a/b.git", rev = "main" }`,
        `local = { path = "../${FAKE_SECRET}" }`,
        'weird = "*"',
        "[tool.poetry.group.dev.dependencies]",
        'pytest = "^8"',
        "[tool.poetry.dev-dependencies]",
        'black = "^24"',
        "[[tool.poetry.source]]",
        'name = "privado"',
        `url = "https://user:${FAKE_SECRET}@pypi.example/simple"`,
        "",
      ].join("\n"),
    );
    expect(manifest?.name).toBe("demo");
    expect(entries(manifest!.runtime)).toEqual([
      ["django", "^5.0"],
      ["celery", "^5.3"],
      ["local", undefined],
      ["private", undefined],
      ["weird", undefined],
    ]);
    expect(entries(manifest!.dev)).toEqual([
      ["black", "^24"],
      ["pytest", "^8"],
    ]);
    expect(manifest?.usesPoetry).toBe(true);
    expect(
      JSON.stringify(manifest, (_, v: unknown) => (v instanceof Map ? [...v] : v)),
    ).not.toContain(FAKE_SECRET);
  });

  it("nombre no válido se descarta; tipos incorrectos se ignoran campo a campo", () => {
    const manifest = parsePyproject(
      [
        "[project]",
        `name = "demo ${FAKE_SECRET}"`,
        'dependencies = "django"',
        "optional-dependencies = 3",
        "[tool]",
        "poetry = 1",
        "",
      ].join("\n"),
    );
    expect(manifest).toEqual({
      runtime: new Map(),
      dev: new Map(),
      isProject: true,
      usesPoetry: false,
      isUvWorkspace: false,
    });
  });

  it("el nombre solo se usa en minúsculas: un token con forma de PEP 508 no pasa", () => {
    expect(isSafeProjectName("demo-api")).toBe(true);
    expect(isSafeProjectName("my_pkg.core")).toBe(true);
    expect(isSafeProjectName(FAKE_SECRET)).toBe(false);
    expect(isSafeProjectName("Django")).toBe(false);
    expect(parsePyproject(`[project]\nname = "${FAKE_SECRET}"\n`)?.name).toBeUndefined();
  });

  it("raíz de un workspace de uv: [tool.uv.workspace] como tabla", () => {
    const root =
      '[dependency-groups]\ndev = ["ruff"]\n[tool.uv.workspace]\nmembers = ["backend"]\n';
    expect(parsePyproject(root)).toMatchObject({ isUvWorkspace: true, isProject: false });
    expect(parsePyproject("[tool.uv]\nworkspace = 1\n")?.isUvWorkspace).toBe(false);
    expect(parsePyproject('[project]\nname = "x"\n')?.isUvWorkspace).toBe(false);
  });

  it("solo configuración de herramientas: no es un proyecto", () => {
    expect(parsePyproject("[tool.ruff]\nline-length = 100\n")).toMatchObject({
      isProject: false,
    });
    expect(parsePyproject("no es toml =")).toBeUndefined();
  });
});
