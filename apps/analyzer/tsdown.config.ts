import { defineConfig } from "tsdown";

// Empaqueta la CLI (dist/cli.mjs) y el proceso de análisis (dist/worker/main.mjs; en la nube, dist/worker/cloud.mjs). Los paquetes del workspace se incluyen en el bundle.
export default defineConfig({
  entry: ["src/cli.ts", "src/worker/main.ts", "src/worker/cloud.ts"],
  format: "esm",
  platform: "node",
  target: "node24",
  noExternal: [/^@infra-map\//],
  clean: true,
});
