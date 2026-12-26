import { describe, expect, it } from "vitest";
import { applyPatches } from "./patches.ts";

const TEXT = "// ñ 🙂\nf({ secure: false, httpOnly: false });\n";
const first = TEXT.indexOf("false");
const second = TEXT.lastIndexOf("false");
const flip = (start: number, text = "true") => ({ start, end: start + 5, text });

describe("applyPatches (ADR-061)", () => {
  it("cambia solo esos valores", () => {
    expect(applyPatches(TEXT, [])).toBe(TEXT);
    expect(applyPatches(TEXT, [flip(first), flip(second)])).toBe(
      "// ñ 🙂\nf({ secure: true, httpOnly: true });\n",
    );
  });

  it.each([
    ["otro texto", [flip(first, "true; robar()")]],
    ["otro sitio", [flip(first + 1)]],
    ["un cambio que no es de la lista", [{ start: 0, end: 0, text: "x" }]],
    ["desordenados", [flip(second), flip(first)]],
    ["repetidos", [flip(first), flip(first)]],
    ["fuera del archivo", [flip(9999)]],
    ["negativos", [flip(first - TEXT.length)]],
  ])("rechaza %s", (_name, patches) => {
    expect(applyPatches(TEXT, patches)).toBeUndefined();
  });
});
