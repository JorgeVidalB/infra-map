import { validateGraph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, type TempRepo } from "../../test/fixtures.ts";
import { analyze } from "../analyze.ts";
import { ROOT_ID } from "../ids.ts";
import { dockerComposeDetector } from "./docker-compose.ts";
import { goDetector } from "./go.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-17T12:00:00Z");
const run = async (files: Record<string, string>, detectors = [goDetector]) => {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name: "demo", detectors, lenses: [] });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
};

const GO_MOD = [
  "module example.com/acme/api",
  "",
  "go 1.23",
  "",
  "require (",
  "\tgithub.com/gin-gonic/gin v1.10.0",
  "\tgithub.com/jackc/pgx/v5 v5.7.1",
  "\tgithub.com/aws/aws-sdk-go-v2/service/s3 v1.67.0",
  "\tgithub.com/bytedance/sonic v1.12.0 // indirect",
  ")",
  "",
].join("\n");

describe("detector go (tarea 6A.2, ADR-039)", () => {
  it("una API Gin: backend con su stack y el nombre del módulo", async () => {
    const { graph, warnings } = await run({
      "api/go.mod": GO_MOD,
      "api/main.go": "package main\n",
    });
    expect(warnings).toEqual([]);
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name, n.location?.path])).toEqual([
      [ROOT_ID, "system", "demo", undefined],
      ["app:api", "backend", "api", "api/"],
    ]);
    // Solo Gin lleva versión: la de pgx no es la de Postgres, ni la del SDK la de S3.
    expect(graph.nodes[1]?.tech).toEqual([
      { name: "AWS S3" },
      { name: "Gin", version: "1.10.0" },
      { name: "Golang", version: "1.23" },
      { name: "Postgres" },
    ]);
  });

  it("varios módulos (go.work): una app por módulo y la raíz no lo es", async () => {
    const { graph } = await run({
      "go.work": "go 1.23\n\nuse (\n\t./svc/a\n\t./svc/b\n)\n",
      "svc/a/go.mod": "module example.com/a\n\ngo 1.23\n",
      "svc/b/go.mod": "module example.com/b/v3\n\ngo 1.23\n",
      "tests/go.mod": "module example.com/tests\n",
    });
    expect(graph.nodes.map((n) => [n.id, n.kind, n.name])).toEqual([
      [ROOT_ID, "system", "demo"],
      ["app:svc/a", "module", "a"],
      ["app:svc/b", "module", "b"],
    ]);
  });

  it("un nombre de módulo con forma de secreto no llega al grafo", async () => {
    const { graph } = await run({ "go.mod": `module example.com/${FAKE_SECRET}\n` });
    expect(graph.nodes.find((n) => n.id === "app:.")?.name).toBe("demo");
    expect(JSON.stringify(graph)).not.toContain(FAKE_SECRET);
  });

  it("se fusiona con el servicio de docker-compose que lo construye", async () => {
    const { graph } = await run(
      {
        "api/go.mod": GO_MOD,
        "docker-compose.yml":
          "services:\n  api:\n    build: ./api\n  db:\n    image: postgres:16\n",
      },
      [goDetector, dockerComposeDetector],
    );
    const api = graph.nodes.find((n) => n.location?.path === "api/");
    expect(api).toMatchObject({ id: "app:api", kind: "backend" });
    expect(graph.nodes.filter((n) => n.location?.path === "api/")).toHaveLength(1);
  });
});
