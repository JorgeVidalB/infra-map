import { describe, expect, it } from "vitest";
import { getVersionInfo } from "./index.ts";

describe("getVersionInfo", () => {
  it("devuelve la versión del analizador y del esquema", () => {
    const info = getVersionInfo();
    expect(info.analyzer).toMatch(/^\d+\.\d+\.\d+$/);
    expect(info.schema).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
