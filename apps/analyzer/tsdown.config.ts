import { defineConfig } from "tsdown";

// Empaqueta la CLI en dist/cli.js. Los paquetes del workspace se incluyen en el bundle.
export default defineConfig({
  entry: ["src/cli.ts"],
  format: "esm",
  platform: "node",
  target: "node24",
  noExternal: [/^@infra-map\//],
  clean: true,
});
