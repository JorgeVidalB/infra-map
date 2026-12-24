/**
 * El ejemplo "Infra Map" de la web (tarea 4.1, ADR-021) es el grafo de este repo. Si cambia la
 * estructura (paquetes, `.infra-map.yaml`, detectores), hay que regenerarlo con:
 *
 *   pnpm --filter @infra-map/analyzer web-example
 *
 * Solo se compara la estructura (ids, tipos, nombres, padres y aristas), no las tecnologías ni
 * sus versiones: así una actualización de dependencias no obliga a regenerarlo.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Graph } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { analyze } from "./analyze.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const EXAMPLE = path.join(REPO_ROOT, "apps/web/src/examples/infra-map.graph.json");

function structure(graph: Graph) {
  return {
    project: graph.project.name,
    nodes: graph.nodes.map(({ id, kind, name, parentId, level }) => ({
      id,
      kind,
      name,
      parentId,
      level,
    })),
    edges: graph.edges,
  };
}

// Analiza el repo entero: unos 4 s sin carga, más con las otras suites a la vez.
const TIMEOUT_MS = 30_000;

describe("ejemplo de la web: el grafo de este repo", () => {
  it(
    "coincide con lo que produce hoy el analizador (si falla, regenera con web-example)",
    async () => {
      const example = JSON.parse(await readFile(EXAMPLE, "utf8")) as Graph;
      const { graph } = await analyze(REPO_ROOT, { name: "infra-map" });
      expect(structure(graph)).toEqual(structure(example));
    },
    TIMEOUT_MS,
  );
});
