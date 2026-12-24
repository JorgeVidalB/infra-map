import { defineConfig } from "vitest/config";

// Varios tests lanzan la CLI como proceso aparte o analizan el repo entero. Con las suites de los
// otros paquetes a la vez (así corre la CI) pueden pasar de los 5 s por defecto.
export default defineConfig({
  test: { testTimeout: 30_000 },
});
