import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { readGraphFile } from "./read-graph-file.ts";

const asFile = (text: string) => new File([text], "graph.json", { type: "application/json" });

describe("readGraphFile", () => {
  it("valida el ejemplo Nova Store", async () => {
    const result = await readGraphFile(asFile(example));
    expect(result.ok && result.graph.project.name).toBe("Nova Store");
  });

  it("rechaza un archivo que no es JSON", async () => {
    const result = await readGraphFile(asFile("hola"));
    expect(result.ok).toBe(false);
  });

  it("rechaza un archivo demasiado grande sin leerlo", async () => {
    const result = await readGraphFile(asFile(example), 10);
    expect(!result.ok && result.errors[0]?.message).toContain("demasiado grande");
  });
});
