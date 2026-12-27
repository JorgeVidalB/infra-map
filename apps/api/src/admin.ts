import process from "node:process";
import { parseArgs } from "node:util";

import { ConfigError, loadDatabaseUrl, loadWebOrigin } from "./config.ts";
import { createDatabase } from "./db/client.ts";
import type { Db } from "./db/database.ts";
import { createInvitation } from "./db/invitations.ts";
import { issueCode, membersByEmail } from "./db/recovery.ts";
import { type Role, ROLES } from "./db/schema.ts";
import { revokeToken } from "./db/tokens.ts";
import { allowWorkspaces } from "./db/users.ts";
import { createWorkspace } from "./db/workspaces.ts";
import { DomainError } from "./domain/errors.ts";
import { invitationUrl } from "./domain/invitations.ts";
import { ADMIN_RECOVERY_HOURS } from "./domain/limits.ts";
import { recoveryUrl } from "./domain/recovery.ts";
import { createToken, parseDays, parseScopes, TokenRequestError } from "./domain/tokens.ts";
import { EMAIL_PATTERN } from "./routes/schemas.ts";

// Comandos de administración (ADR-033, B2). Corren donde está `DATABASE_URL`, nunca por HTTP:
//
//   admin bootstrap --workspace <nombre> [--days 90]
//   admin invite --workspace-id <uuid> --email <correo> [--role owner]   (con `WEB_ORIGIN`)
//   admin recover --workspace-id <uuid> --email <correo> | --user-id <uuid>   (con `WEB_ORIGIN`)
//   admin allow-workspaces --workspace-id <uuid> --email <correo> | --user-id <uuid> [--off]
//   admin token --workspace-id <uuid> --name <nombre> [--scopes read,write] [--days 90]
//   admin revoke --workspace-id <uuid> --token-id <uuid>
//
// El token y el enlace se muestran una sola vez; en la base solo queda su hash. `invite` da el
// primer dueño a un workspace: los demás los invita él desde la web (ADR-053, L6). `recover` deja
// entrar a quien perdió sus llaves y sus códigos (ADR-054, P4). `allow-workspaces` deja a una persona
// crear workspaces desde la web, o con `--off` se lo quita (ADR-065, C2).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Como el nombre de un proyecto: sin caracteres de control ni espacios en los extremos.
const NAME = /^[^\s\p{Cc}](?:[^\p{Cc}]{0,98}[^\s\p{Cc}])?$/u;

const EMAIL = new RegExp(EMAIL_PATTERN);

class UsageError extends Error {
  override name = "UsageError";
}

function required(value: string | undefined, flag: string, pattern: RegExp): string {
  if (value === undefined || !pattern.test(value)) throw new UsageError(`${flag} no es válido`);
  return value;
}

function parseRole(value: string): Role {
  const role = ROLES.find((known) => known === value);
  if (role === undefined) throw new UsageError(`--role debe ser uno de: ${ROLES.join(", ")}`);
  return role;
}

async function onlyMember(db: Db, workspaceId: string, email: string): Promise<string> {
  const [userId, ...others] = await membersByEmail(db, workspaceId, email);
  if (userId === undefined) throw new DomainError("not_found");
  if (others.length > 0) {
    const ids = [userId, ...others].join(", ");
    throw new UsageError(`hay varias personas con ese correo; elige una con --user-id: ${ids}`);
  }
  return userId;
}

function printToken(result: { tokenId: string; token: string; expiresAt: Date }): void {
  console.log(`token id: ${result.tokenId}`);
  console.log(`caduca:   ${result.expiresAt.toISOString()}`);
  console.log(`token:    ${result.token}`);
  console.log("Guárdalo ahora: no se vuelve a mostrar.");
}

interface PersonFlags {
  readonly "user-id"?: string | undefined;
  readonly "workspace-id"?: string | undefined;
  readonly email?: string | undefined;
}

/** La persona de `--user-id`, o la única con ese correo en el workspace. */
async function personOf(db: Db, values: PersonFlags): Promise<string> {
  if (values["user-id"] !== undefined) return required(values["user-id"], "--user-id", UUID);
  return onlyMember(
    db,
    required(values["workspace-id"], "--workspace-id", UUID),
    required(values.email, "--email", EMAIL),
  );
}

async function run(db: Db, command: string | undefined, args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      workspace: { type: "string" },
      "workspace-id": { type: "string" },
      name: { type: "string" },
      scopes: { type: "string" },
      days: { type: "string" },
      "token-id": { type: "string" },
      email: { type: "string" },
      role: { type: "string" },
      "user-id": { type: "string" },
      off: { type: "boolean" },
    },
  });
  if (command === "bootstrap") {
    const workspaceId = await createWorkspace(db, required(values.workspace, "--workspace", NAME));
    console.log(`workspace id: ${workspaceId}`);
    const days = parseDays(values.days);
    printToken(
      await createToken(db, { workspaceId, name: "bootstrap", scopes: ["read", "write"], days }),
    );
    return;
  }
  if (command === "invite") {
    const webOrigin = loadWebOrigin(process.env);
    const { invitation, secret } = await createInvitation(db, {
      workspaceId: required(values["workspace-id"], "--workspace-id", UUID),
      email: required(values.email, "--email", EMAIL),
      role: parseRole(values.role ?? "owner"),
    });
    console.log(`invitación: ${invitation.email} como ${invitation.role}`);
    console.log(`caduca:     ${invitation.expiresAt}`);
    console.log(`enlace:     ${invitationUrl(webOrigin, secret)}`);
    console.log("Envíalo solo a esa persona: no se vuelve a mostrar.");
    return;
  }
  if (command === "recover") {
    const webOrigin = loadWebOrigin(process.env);
    const code = await issueCode(db, await personOf(db, values));
    console.log(`caduca en: ${ADMIN_RECOVERY_HOURS} horas`);
    console.log(`enlace:    ${recoveryUrl(webOrigin, code)}`);
    console.log("Da acceso a todos sus workspaces: comprueba quién es antes de enviarlo.");
    return;
  }
  if (command === "allow-workspaces") {
    const allowed = values.off !== true;
    await allowWorkspaces(db, await personOf(db, values), allowed);
    console.log(allowed ? "ya puede crear workspaces" : "ya no puede crear workspaces");
    return;
  }
  if (command === "token") {
    printToken(
      await createToken(db, {
        workspaceId: required(values["workspace-id"], "--workspace-id", UUID),
        name: required(values.name, "--name", NAME),
        scopes: parseScopes(values.scopes ?? "read,write"),
        days: parseDays(values.days),
      }),
    );
    return;
  }
  if (command === "revoke") {
    const revoked = await revokeToken(
      db,
      required(values["workspace-id"], "--workspace-id", UUID),
      required(values["token-id"], "--token-id", UUID),
    );
    console.log(revoked ? "token revocado" : "no hay un token activo con ese id en ese workspace");
    return;
  }
  throw new UsageError(
    "comando desconocido (bootstrap, invite, recover, allow-workspaces, token o revoke)",
  );
}

function failure(error: unknown): string {
  if (error instanceof DomainError) return `rechazado (${error.code})`;
  if (
    error instanceof ConfigError ||
    error instanceof UsageError ||
    error instanceof TokenRequestError
  ) {
    return error.message;
  }
  if (
    error instanceof Error &&
    "code" in error &&
    String(error.code).startsWith("ERR_PARSE_ARGS")
  ) {
    return "argumentos no válidos";
  }
  // Los errores de pg pueden citar la cadena de conexión o el SQL: solo el código.
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  return /^[A-Z0-9_]{1,40}$/.test(code) ? `falló (${code})` : "falló";
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const { db, close } = createDatabase(loadDatabaseUrl(process.env));
  try {
    await run(db, command, args);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error(`infra-map admin: ${failure(error)}`);
  process.exit(1);
});
