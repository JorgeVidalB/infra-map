import process from "node:process";

import { buildApp } from "./app.ts";
import { workosProvider } from "./auth/workos.ts";
import { ConfigError, loadConfig, type LoginConfig } from "./config.ts";
import { createDatabase } from "./db/client.ts";
import { assertRlsApplies, RlsError } from "./db/scope.ts";

// Punto de entrada del servidor (ADR-032). Toda la lógica está en `buildApp`, que se prueba sin
// abrir puertos.

// Un error de configuración ya viene sin valores; de cualquier otro solo se muestra su código
// (por ejemplo, EADDRINUSE).
function startupMessage(error: unknown): string {
  if (error instanceof ConfigError || error instanceof RlsError) return error.message;
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  return /^[A-Z0-9_]{1,40}$/.test(code) ? `no se pudo arrancar (${code})` : "no se pudo arrancar";
}

function loginOptions({ webOrigin, workosClientId, workosApiKey }: LoginConfig) {
  const provider = workosProvider({
    clientId: workosClientId,
    apiKey: workosApiKey,
    // La web reenvía `/api` a la API en su mismo origen (ADR-052, N3).
    redirectUri: `${webOrigin}/api/v1/auth/callback`,
    logoutReturnTo: webOrigin,
  });
  return { provider, webOrigin };
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const database = createDatabase(config.databaseUrl);
  await assertRlsApplies(database.db);
  const app = buildApp(config, database.db, {
    corsOrigins: config.corsOrigins,
    trustProxyHops: config.trustProxyHops,
    login: config.login && loginOptions(config.login),
  });
  app.addHook("onClose", database.close);

  const shutdown = (signal: NodeJS.Signals): void => {
    app.log.info({ signal }, "cerrando");
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  console.error(`infra-map api: ${startupMessage(error)}`);
  process.exit(1);
});
