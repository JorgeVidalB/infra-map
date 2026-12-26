import { createPrivateKey, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";

import { buildApp } from "./app.ts";
import { type CloudJobs, type Config, ConfigError, loadConfig, type LocalJobs } from "./config.ts";
import { createDatabase } from "./db/client.ts";
import { assertRlsApplies, RlsError } from "./db/scope.ts";
import { checksReader } from "./github/checks.ts";
import { alertFixer } from "./github/fixes.ts";
import { pieceCreator } from "./github/pieces.ts";
import { projectStarter } from "./github/starter.ts";
import { pullClient } from "./github/pulls.ts";
import { mapProposer } from "./github/proposals.ts";
import { repositoryOpener } from "./github/repository.ts";
import { googleIdentity } from "./google/identity.ts";
import { taskQueue } from "./google/tasks.ts";
import { cloudLauncher } from "./jobs/cloud-launcher.ts";
import { localLauncher } from "./jobs/launcher.ts";

// Punto de entrada del servidor (ADR-032). Toda la lógica está en `buildApp`, que se prueba sin
// abrir puertos.

// Un error de configuración ya viene sin valores; de cualquier otro solo se muestra su código
// (por ejemplo, EADDRINUSE).
function startupMessage(error: unknown): string {
  if (error instanceof ConfigError || error instanceof RlsError) return error.message;
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  return /^[A-Z0-9_]{1,40}$/.test(code) ? `no se pudo arrancar (${code})` : "no se pudo arrancar";
}

function loadPrivateKey(file: string, variable: string): KeyObject {
  try {
    return createPrivateKey(readFileSync(file));
  } catch {
    // Sin el error original: podría citar la ruta o el contenido.
    throw new ConfigError(`${variable} no es un archivo con una clave privada`);
  }
}

function loadLauncher(launcher: LocalJobs | CloudJobs, port: number) {
  if (launcher.kind === "local") {
    const { workerPath } = launcher;
    return { launcher: localLauncher({ workerPath, apiUrl: `http://127.0.0.1:${port}` }) };
  }
  const { job, account, audience, queue, tasksAccount, apiUrl } = launcher;
  return {
    launcher: cloudLauncher({ job }),
    verifyIdentity: googleIdentity({ audience, account }),
    tasks: {
      createTask: taskQueue({ queue, apiUrl, account: tasksAccount, audience }),
      verifyTask: googleIdentity({ audience, account: tasksAccount }),
    },
  };
}

function loadJobs({ github, jobs, port }: Config) {
  if (github === undefined || jobs === undefined) return undefined;
  const key = {
    clientId: github.clientId,
    privateKey: loadPrivateKey(jobs.privateKeyFile, "GITHUB_APP_PRIVATE_KEY_FILE"),
  };
  return {
    opener: repositoryOpener(key),
    checks: checksReader(key),
    ...loadLauncher(jobs.launcher, port),
    refreshMs: jobs.refreshMinutes * 60_000,
  };
}

function loadEditor({ editor }: Config) {
  if (editor === undefined) return undefined;
  const { privateKeyFile, ...client } = editor;
  const privateKey = loadPrivateKey(privateKeyFile, "GITHUB_EDITOR_PRIVATE_KEY_FILE");
  const key = { clientId: client.clientId, privateKey };
  return {
    client,
    proposer: mapProposer(key),
    fixer: alertFixer(key),
    pieces: pieceCreator(key),
    starter: projectStarter(key),
    pulls: pullClient(key),
  };
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const database = createDatabase(config.databaseUrl);
  await assertRlsApplies(database.db);
  const app = buildApp(config, database.db, {
    trustProxyHops: config.trustProxyHops,
    gatewayKeys: config.gatewayKeys,
    login: config.login,
    github: config.github,
    editor: loadEditor(config),
    webhookSecret: config.github?.webhookSecret,
    jobs: loadJobs(config),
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
