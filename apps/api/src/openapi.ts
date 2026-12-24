import swagger from "@fastify/swagger";
import type { FastifyInstance } from "fastify";

import { buildApp } from "./app.ts";
import type { LoginProvider } from "./auth/provider.ts";
import type { Db } from "./db/database.ts";
import { DEFAULT_GRAPH_MAX_BYTES } from "./domain/limits.ts";

// OpenAPI generado desde las rutas (ADR-033, B9). Solo en desarrollo: el servidor no lo expone.
// Las rutas no tocan la base al registrarse, así que no hace falta una real.

function registerSwagger(app: FastifyInstance): void {
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "Infra Map API",
        version: "0.1.0",
        description: 'API de Infra Map (ADR-032 y ADR-033). Errores: `{ "error": "<código>" }`.',
      },
      components: {
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer" },
          cookieAuth: { type: "apiKey", in: "cookie", name: "__Host-im_session" },
        },
      },
    },
  });
}

export async function generateOpenapi(): Promise<unknown> {
  const app = buildApp({ logLevel: "silent", graphMaxBytes: DEFAULT_GRAPH_MAX_BYTES }, {} as Db, {
    beforeRoutes: registerSwagger,
    login: { provider: {} as LoginProvider, webOrigin: "https://example.com" },
  });
  await app.ready();
  const spec = app.swagger();
  await app.close();
  return spec;
}
