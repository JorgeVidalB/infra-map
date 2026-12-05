import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "./index.ts";

describe("graph-schema", () => {
  it("expone una versión semver", () => {
    expect(SCHEMA_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
