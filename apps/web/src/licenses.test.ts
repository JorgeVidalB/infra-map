import elkLicense from "elkjs/LICENSE.md?raw";
import { describe, expect, it } from "vitest";
import published from "../public/licenses/elkjs.txt?raw";

describe("licencias de terceros (ADR-022, L0)", () => {
  it("el build publica la licencia de elkjs tal como viene en el paquete instalado", () => {
    // Si falla tras actualizar elkjs: cp node_modules/elkjs/LICENSE.md public/licenses/elkjs.txt
    expect(published).toBe(elkLicense);
  });
});
