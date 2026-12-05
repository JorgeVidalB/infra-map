import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toJsonSchema } from "./json-schema.ts";

describe("graph.schema.json", () => {
  it("está al día con el esquema TypeBox (si falla: pnpm --filter @infra-map/graph-schema generate)", () => {
    const committed = readFileSync(new URL("../graph.schema.json", import.meta.url), "utf8");
    expect(committed).toBe(toJsonSchema());
  });
});
