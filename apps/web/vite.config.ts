/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { parseApiOrigin, withApiOrigin } from "./src/api/origin.ts";

/** Añade el origen de la API a la CSP de un archivo `_headers` (ADR-034, D3). */
function headersWithApi(text: string, apiOrigin: string | undefined): string {
  return text.replace(
    /^(\s+Content-Security-Policy:\s*)(.+)$/m,
    (_line, prefix: string, csp: string) => `${prefix}${withApiOrigin(csp.trim(), apiOrigin)}`,
  );
}

/**
 * Cabeceras de producción (`public/_headers`, Cloudflare) para `vite preview`: así se prueba en
 * local con la misma CSP (ADR-022, L9). Solo lee las líneas `Nombre: valor` sangradas.
 */
function productionHeaders(apiOrigin: string | undefined): Record<string, string> {
  const text = headersWithApi(
    readFileSync(new URL("public/_headers", import.meta.url), "utf8"),
    apiOrigin,
  );
  const headers: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (match?.[1] && match[2]) headers[match[1]] = match[2].trim();
  }
  return headers;
}

/** Escribe el `_headers` del build con el origen de la API en `connect-src` (ADR-034, D3). */
function apiCsp(apiOrigin: string | undefined): Plugin {
  let outDir = "dist";
  return {
    name: "infra-map-api-csp",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      if (apiOrigin === undefined) return;
      const file = join(outDir, "_headers");
      writeFileSync(file, headersWithApi(readFileSync(file, "utf8"), apiOrigin));
    },
  };
}

export default defineConfig(({ mode }) => {
  // Falla el build si VITE_API_ORIGIN no es un origen exacto: entra tal cual en la CSP.
  const apiOrigin = parseApiOrigin(loadEnv(mode, process.cwd(), "VITE_").VITE_API_ORIGIN);
  return {
    plugins: [react(), tailwindcss(), apiCsp(apiOrigin)],
    build: {
      sourcemap: true,
    },
    // El worker del grafo carga los ejemplos con `import()`: necesita formato ES (no IIFE).
    worker: {
      format: "es",
    },
    preview: {
      headers: productionHeaders(apiOrigin),
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test-setup.ts"],
    },
  };
});
