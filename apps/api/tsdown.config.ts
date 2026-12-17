import { defineConfig } from "tsdown";

// Empaqueta el servidor y el comando de migraciones en dist/ (ADR-032). Las dependencias se quedan
// fuera del bundle: la imagen Docker de la 6.5 instala las de producción.
export default defineConfig({
  entry: ["src/server.ts", "src/migrate.ts", "src/admin.ts"],
  // El contrato (paquete del workspace) va dentro del bundle.
  deps: { alwaysBundle: [/^@infra-map\//] },
  format: "esm",
  platform: "node",
  target: "node24",
  clean: true,
});
