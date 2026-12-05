import { ID_PATTERN } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { makeId } from "./ids.ts";

describe("makeId", () => {
  it("une partes con : y conserva caracteres válidos", () => {
    expect(makeId("app", "apps/web")).toBe("app:apps/web");
    expect(makeId("pkg", "@scope/name@1.2")).toBe("pkg:@scope/name@1.2");
  });

  it("sustituye caracteres no válidos y asegura un primer carácter válido", () => {
    expect(makeId("app", "mi carpeta/ñandú")).toBe("app:mi-carpeta/-and-");
    expect(makeId(".oculto")).toBe("x.oculto");
  });

  it("recorta ids largos con un hash: deterministas, únicos y válidos", () => {
    const a = makeId("file", "a".repeat(300));
    const b = makeId("file", `${"a".repeat(299)}b`);
    expect(a).toHaveLength(200);
    expect(a).not.toBe(b);
    expect(makeId("file", "a".repeat(300))).toBe(a);
    expect(new RegExp(ID_PATTERN).test(a)).toBe(true);
  });
});
