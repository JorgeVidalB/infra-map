/**
 * Regresión con repos reales (tarea 3.7, ADR-018). Cada fixture se crea en una carpeta temporal y
 * su grafo se compara con el snapshot `<nombre>.graph.json`. Un cambio en un detector que altere
 * estos grafos tiene que verse en el diff del PR. Para aceptarlo: `vitest run -u`.
 */
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../test/fixtures.ts";
import {
  fixtureKind,
  isModelSkeleton,
  parseSources,
  readBundle,
  SOURCES,
} from "../test/real-repos.ts";
import { analyze } from "./analyze.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-10T12:00:00Z");
const sources = SOURCES;

describe("repos reales (tarea 3.7)", () => {
  it("hay entre 3 y 5 repos, con commit fijado y licencia", () => {
    expect(sources.length).toBeGreaterThanOrEqual(3);
    expect(sources.length).toBeLessThanOrEqual(5);
    for (const source of sources) {
      expect(source.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.license).not.toBe("");
    }
  });

  it("sources.json rechaza valores que escaparían de la URL o de .tools/real/", () => {
    const good = sources[0];
    expect(good).toBeDefined();
    const bad: Record<string, string>[] = [
      { name: "../fuera" },
      { name: "a/b" },
      { name: "" },
      { repo: "org/.." },
      { repo: "org/repo/../../x" },
      { repo: "org/repo?x=1" },
      { repo: "user@evil.example/repo" },
      { commit: "main" },
      { commit: "../../x" },
      { sha256: "abc" },
      { license: "MIT; rm -rf" },
    ];
    for (const change of bad) {
      expect(() => parseSources([{ ...good, ...change }])).toThrow(TypeError);
    }
    expect(() => parseSources([good, good])).toThrow(TypeError);
    expect(() => parseSources([{ ...good, why: 1 }])).toThrow(TypeError);
    expect(() => parseSources({})).toThrow(TypeError);
    expect(parseSources([good])).toEqual([good]);
  });

  it("la fixture guarda el .infra-map.yaml de la raíz y no los de subcarpetas", () => {
    expect(fixtureKind(".infra-map.yaml")).toBe("copy");
    // Los demás no son el override: como mucho, configuración donde buscar secretos (ADR-029).
    expect(fixtureKind("apps/web/.infra-map.yaml")).toBe("config");
    expect(fixtureKind(".infra-map.yml")).toBe("config");
  });

  for (const source of sources) {
    it(`${source.name}: grafo igual al snapshot`, async () => {
      const bundle = await readBundle(source.name);
      expect(bundle.source.commit).toBe(source.commit);
      expect(bundle.licenseText).not.toBe("");
      // Solo archivos que leen los detectores y las lentes (o marcadores de carpeta).
      const unexpected = Object.keys(bundle.files).filter(
        (p) => !p.endsWith("/.keep") && fixtureKind(p) === undefined,
      );
      expect(unexpected).toEqual([]);

      repo = await makeRepo(bundle.files);
      const { graph } = await analyze(repo.root, { name: source.name, now });
      expect(validateGraph(graph).ok).toBe(true);
      // El código y la configuración solo se guardan si una lente encontró algo en ellos
      // (ADR-028 L8, ADR-029), salvo los esqueletos de modelos de la lente de datos (ADR-031).
      const withFindings = new Set(graph.findings.map((f) => f.location?.path));
      const unused = Object.entries(bundle.files)
        .filter(([p]) => fixtureKind(p) === "code" || fixtureKind(p) === "config")
        .filter(([p, text]) => !withFindings.has(p) && !isModelSkeleton(text))
        .map(([p]) => p);
      expect(unused).toEqual([]);
      await expect(`${JSON.stringify(graph, null, 2)}\n`).toMatchFileSnapshot(
        `../test/real-repos/${source.name}.graph.json`,
      );
      // saleor tiene casi 1800 archivos: el plazo por defecto (5 s) no basta bajo carga.
    }, 30_000);
  }
});
