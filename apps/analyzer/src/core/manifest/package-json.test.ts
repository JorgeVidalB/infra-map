import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { safeVersion } from "@infra-map/override/version";
import { parsePackageJson, parsePackageManager } from "./package-json.ts";

describe("parsePackageJson", () => {
  it("lee nombre, dependencias, workspaces y packageManager", () => {
    const manifest = parsePackageJson(
      JSON.stringify({
        name: "@demo/web",
        dependencies: { react: "^19.1.0" },
        peerDependencies: { "react-dom": "^19.1.0" },
        optionalDependencies: { fsevents: "2" },
        devDependencies: { vitest: "^5.1.2" },
        workspaces: ["apps/*"],
        packageManager: "pnpm@12.26.0",
      }),
    );
    expect(manifest).toEqual({
      name: "@demo/web",
      runtime: new Map([
        ["react", "^19.1.0"],
        ["react-dom", "^19.1.0"],
        ["fsevents", "2"],
      ]),
      dev: new Map([["vitest", "^5.1.2"]]),
      hasWorkspaces: true,
      workspaces: ["apps/*"],
      packageManager: "pnpm@12.26.0",
    });
  });

  it("acepta workspaces en forma de objeto (yarn)", () => {
    const yarn = parsePackageJson('{"workspaces": {"packages": ["a/*"], "nohoist": ["x"]}}');
    expect(yarn?.hasWorkspaces).toBe(true);
    expect(yarn?.workspaces).toEqual(["a/*"]);
    expect(parsePackageJson('{"workspaces": {}}')?.workspaces).toEqual([]);
    const invalid = parsePackageJson('{"workspaces": "a/*"}');
    expect(invalid?.hasWorkspaces).toBe(false);
    expect(invalid?.workspaces).toEqual([]);
  });

  it("devuelve undefined si no es JSON válido o no es un objeto", () => {
    expect(parsePackageJson("{ roto")).toBeUndefined();
    expect(parsePackageJson("[]")).toBeUndefined();
    expect(parsePackageJson("null")).toBeUndefined();
    expect(parsePackageJson('"texto"')).toBeUndefined();
    expect(parsePackageJson("")).toBeUndefined();
  });

  it("descarta solo el campo con tipo incorrecto", () => {
    const manifest = parsePackageJson(
      JSON.stringify({
        name: 42,
        dependencies: { react: 19 },
        devDependencies: ["vitest"],
        peerDependencies: { vue: "^3" },
        packageManager: { pnpm: true },
      }),
    );
    expect(manifest).toEqual({
      runtime: new Map([["vue", "^3"]]),
      dev: new Map(),
      hasWorkspaces: false,
      workspaces: [],
    });
  });

  it("no le afectan claves como __proto__ o constructor", () => {
    const manifest = parsePackageJson(
      '{"__proto__": {"polluted": "si"}, "dependencies": {"__proto__": "1", "constructor": "2"}}',
    );
    expect(manifest?.runtime).toEqual(
      new Map([
        ["__proto__", "1"],
        ["constructor", "2"],
      ]),
    );
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("soporta anidamiento profundo sin desbordar la pila", () => {
    const depth = 500_000;
    const text = `{"dependencies": ${"[".repeat(depth)}${"]".repeat(depth)}}`;
    expect(parsePackageJson(text)).toEqual({
      runtime: new Map(),
      dev: new Map(),
      hasWorkspaces: false,
      workspaces: [],
    });
  });

  it("si una dependencia se repite, gana el primer campo", () => {
    const manifest = parsePackageJson(
      '{"dependencies": {"react": "^19"}, "peerDependencies": {"react": "^18"}}',
    );
    expect(manifest?.runtime.get("react")).toBe("^19");
  });
});

describe("safeVersion (ADR-014, D4)", () => {
  it.each(["^19.1.0", "~5", ">=2.8.3", "<3", "=1.0.0", "1.x", "2.*", "v1.2.3", "2.0.0-rc.1", "8"])(
    "acepta %s",
    (version) => {
      expect(safeVersion(version)).toBe(version);
    },
  );

  it.each([
    `git+https://x:${FAKE_SECRET}@github.com/a/b.git`,
    `https://${FAKE_SECRET}@registry.example/pkg.tgz`,
    "file:../local",
    "workspace:*",
    "npm:react@19",
    "github:user/repo",
    "latest",
    "*",
    ">=1 <2",
    "^1 || ^2",
    `1.0.0-${FAKE_SECRET}`,
    "",
  ])("descarta %s", (version) => {
    expect(safeVersion(version)).toBeUndefined();
  });

  it("recorta espacios", () => {
    expect(safeVersion("  ^1.2.3 ")).toBe("^1.2.3");
    expect(safeVersion(undefined)).toBeUndefined();
  });
});

describe("parsePackageManager", () => {
  it("lee gestor y versión, con o sin hash", () => {
    expect(parsePackageManager("pnpm@12.26.0")).toEqual({ key: "pnpm", version: "12.26.0" });
    expect(parsePackageManager("yarn@4.5.0+sha512.abc123")).toEqual({
      key: "yarn",
      version: "4.5.0",
    });
    expect(parsePackageManager("bun@1.2.0")).toEqual({ key: "bunsh", version: "1.2.0" });
  });

  it("ignora gestores desconocidos y valores raros", () => {
    expect(parsePackageManager("otro@1.0.0")).toBeUndefined();
    expect(parsePackageManager("constructor@1.0.0")).toBeUndefined();
    expect(parsePackageManager("pnpm")).toBeUndefined();
    expect(parsePackageManager(undefined)).toBeUndefined();
    expect(parsePackageManager(`pnpm@https://${FAKE_SECRET}@x/pnpm.tgz`)).toEqual({ key: "pnpm" });
  });
});
