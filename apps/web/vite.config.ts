/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Cabeceras de producción (`public/_headers`, Cloudflare Pages) para `vite preview`: así se prueba
 * en local con la misma CSP (ADR-022, L9). Solo lee las líneas `Nombre: valor` sangradas.
 */
function productionHeaders(): Record<string, string> {
  const text = readFileSync(new URL("public/_headers", import.meta.url), "utf8");
  const headers: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (match?.[1] && match[2]) headers[match[1]] = match[2].trim();
  }
  return headers;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    sourcemap: true,
  },
  // El worker del grafo carga los ejemplos con `import()`: necesita formato ES (no IIFE).
  worker: {
    format: "es",
  },
  preview: {
    headers: productionHeaders(),
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
  },
});
