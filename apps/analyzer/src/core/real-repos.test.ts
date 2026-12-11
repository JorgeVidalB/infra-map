/**
 * Regresión con repos reales (tarea 3.7, ADR-018). Cada fixture se crea en una carpeta temporal y
 * su grafo se compara con el snapshot `<nombre>.graph.json`. Un cambio en un detector que altere
 * estos grafos tiene que verse en el diff del PR. Para aceptarlo: `vitest run -u`.
 */
import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../test/fixtures.ts";
import { fixtureKind, readBundle, readSources } from "../test/real-repos.ts";
import { analyze } from "./analyze.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-10T12:00:00Z");
const sources = await readSources();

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

  for (const source of sources) {
    it(`${source.name}: grafo igual al snapshot`, async () => {
      const bundle = await readBundle(source.name);
      expect(bundle.source.commit).toBe(source.commit);
      expect(bundle.licenseText).not.toBe("");
      // Solo archivos que leen los detectores (o marcadores de carpeta).
      const unexpected = Object.keys(bundle.files).filter(
        (p) => !p.endsWith("/.keep") && fixtureKind(p) === undefined,
      );
      expect(unexpected).toEqual([]);

      repo = await makeRepo(bundle.files);
      const { graph } = await analyze(repo.root, { name: source.name, now });
      expect(validateGraph(graph).ok).toBe(true);
      await expect(`${JSON.stringify(graph, null, 2)}\n`).toMatchFileSnapshot(
        `../test/real-repos/${source.name}.graph.json`,
      );
    });
  }
});
