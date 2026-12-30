import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { testDatabase, type TestDatabase } from "../test/db.ts";
import type { Db } from "./database.ts";
import * as schema from "./schema.ts";
import { assertRlsApplies, RlsError, type Scope, withScope } from "./scope.ts";

// RLS (ADR-053) con el rol de la API. Las consultas de aquí no filtran a propósito: simulan el
// descuido del que protege esta barrera.

const TABLES = {
  workspace: schema.workspace,
  membership: schema.membership,
  invitation: schema.invitation,
  project: schema.project,
  repository: schema.repository,
  github_repository: schema.githubRepository,
  repository_checks: schema.repositoryChecks,
  map_proposal: schema.mapProposal,
  piece_proposal: schema.pieceProposal,
  alert_fix: schema.alertFix,
  project_task: schema.projectTask,
  delivery: schema.delivery,
  review_draft: schema.reviewDraft,
  review_report: schema.reviewReport,
  handover_step: schema.handoverStep,
  github_offer: schema.githubOffer,
  analysis_run: schema.analysisRun,
  analysis_job: schema.analysisJob,
  api_token: schema.apiToken,
  app_user: schema.appUser,
  passkey: schema.passkey,
  passkey_challenge: schema.passkeyChallenge,
  recovery_code: schema.recoveryCode,
  user_session: schema.userSession,
} as const;
type TableName = keyof typeof TABLES;
const NAMES = Object.keys(TABLES) as TableName[];
const WORKSPACE_TABLES = [
  "membership",
  "invitation",
  "project",
  "repository",
  "github_repository",
  "repository_checks",
  "map_proposal",
  "piece_proposal",
  "alert_fix",
  "project_task",
  "delivery",
  "review_draft",
  "review_report",
  "handover_step",
  "analysis_run",
  "analysis_job",
  "api_token",
] as const;

interface Tenant {
  readonly workspaceId: string;
  readonly userId: string;
  readonly credentialId: string;
  readonly challengeHash: string;
  readonly codeHash: string;
  readonly tokenHash: string;
  readonly invitationHash: string;
  readonly sessionHash: string;
  readonly jobHash: string;
  readonly fixHash: string;
}

let database: TestDatabase;
let a: Tenant;
let b: Tenant;

const TOMORROW = new Date(Date.now() + 86_400_000);

function hash(): string {
  return (randomUUID() + randomUUID()).replaceAll("-", "");
}

// Un workspace con una fila en cada tabla, creado como dueño del esquema.
async function seed(owner: Db, email: string): Promise<Tenant> {
  const tenant: Tenant = {
    workspaceId: randomUUID(),
    userId: randomUUID(),
    credentialId: hash(),
    challengeHash: hash(),
    codeHash: hash(),
    tokenHash: hash(),
    invitationHash: hash(),
    sessionHash: hash(),
    jobHash: hash(),
    fixHash: hash(),
  };
  const { workspaceId, userId } = tenant;
  await owner.insert(schema.workspace).values({ id: workspaceId, name: "Workspace" });
  await owner.insert(schema.appUser).values({ id: userId, email });
  await owner.insert(schema.membership).values({ workspaceId, userId, role: "owner" });
  await owner.insert(schema.passkey).values({
    userId,
    name: "Llave",
    credentialId: tenant.credentialId,
    publicKey: "clave",
    counter: 0,
    transports: [],
    backedUp: false,
  });
  await owner
    .insert(schema.passkeyChallenge)
    .values({ challengeHash: tenant.challengeHash, purpose: "login", expiresAt: TOMORROW });
  await owner.insert(schema.recoveryCode).values({ userId, codeHash: tenant.codeHash });
  await owner
    .insert(schema.userSession)
    .values({ userId, sessionHash: tenant.sessionHash, expiresAt: TOMORROW });
  await owner.insert(schema.invitation).values({
    workspaceId,
    email: "invitada@example.com",
    role: "viewer",
    tokenHash: tenant.invitationHash,
    expiresAt: TOMORROW,
  });
  await owner.insert(schema.apiToken).values({
    workspaceId,
    name: "ci",
    tokenHash: tenant.tokenHash,
    scopes: ["read"],
    expiresAt: TOMORROW,
  });
  const [project] = await owner
    .insert(schema.project)
    .values({ workspaceId, name: "Nova Store" })
    .returning();
  await owner
    .insert(schema.repository)
    .values({ workspaceId, projectId: project!.id, name: "nova-web" });
  const github = { workspaceId, githubId: 1, installationId: 2, fullName: "nova/web" };
  await owner.insert(schema.githubRepository).values({ ...github, projectId: project!.id });
  await owner
    .insert(schema.repositoryChecks)
    .values({ workspaceId, projectId: project!.id, allowed: true, items: [] });
  await owner.insert(schema.mapProposal).values({ workspaceId, projectId: project!.id, edits: [] });
  await owner.insert(schema.pieceProposal).values({
    workspaceId,
    projectId: project!.id,
    template: "api-go",
    name: "pagos",
    folder: "",
  });
  await owner.insert(schema.alertFix).values({
    workspaceId,
    projectId: project!.id,
    ruleId: "security/tls-verification-disabled",
    commitSha: "a".repeat(40),
    files: [],
    secretHash: tenant.fixHash,
  });
  await owner.insert(schema.delivery).values({
    workspaceId,
    projectId: project!.id,
    version: 1,
    // Aquí solo importa que haya una fila.
    content: {} as (typeof schema.delivery.$inferInsert)["content"],
  });
  await owner.insert(schema.reviewDraft).values({
    workspaceId,
    projectId: project!.id,
    revision: 1,
    content: {} as (typeof schema.reviewDraft.$inferInsert)["content"],
  });
  await owner.insert(schema.reviewReport).values({
    workspaceId,
    projectId: project!.id,
    version: 1,
    content: {} as (typeof schema.reviewReport.$inferInsert)["content"],
  });
  await owner
    .insert(schema.handoverStep)
    .values({ workspaceId, projectId: project!.id, step: "code" });
  await owner
    .insert(schema.projectTask)
    .values({ workspaceId, projectId: project!.id, kind: "request", title: "Pedido" });
  await owner.insert(schema.analysisJob).values({
    workspaceId,
    projectId: project!.id,
    state: "running",
    secretHash: tenant.jobHash,
    leaseUntil: TOMORROW,
  });
  await owner
    .insert(schema.githubOffer)
    .values({ ...github, userId, private: true, expiresAt: TOMORROW });
  await owner.insert(schema.analysisRun).values({
    workspaceId,
    projectId: project!.id,
    schemaVersion: "0.4.0",
    graph: {},
    sizeBytes: 2,
    sha256: "a".repeat(64),
  });
  return tenant;
}

function countRows(db: Db, name: TableName): Promise<number> {
  return db.$count(TABLES[name]);
}

// Filas visibles por tabla en un ámbito; solo las tablas con alguna.
async function visible(scope: Scope): Promise<Partial<Record<TableName, number>>> {
  return withScope(database.db, scope, async (tx) => {
    const seen: Partial<Record<TableName, number>> = {};
    for (const name of NAMES) {
      // oxlint-disable-next-line no-await-in-loop -- una transacción es una sola conexión
      const rows = await countRows(tx, name);
      if (rows > 0) seen[name] = rows;
    }
    return seen;
  });
}

async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    return String((cause as { code?: unknown } | undefined)?.code);
  }
  return "sin error";
}

const RLS_VIOLATION = "42501";

beforeAll(async () => {
  database = await testDatabase();
  a = await database.asOwner((owner) => seed(owner, "ana@example.com"));
  b = await database.asOwner((owner) => seed(owner, "bea@example.com"));
});

afterAll(async () => {
  await database.close();
});

describe("cobertura", () => {
  it("todas las tablas de la base tienen RLS y están en estos tests", async () => {
    const result = (await database.db.execute(sql`
      select relname, relrowsecurity from pg_class
      where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`)) as unknown as {
      rows: { relname: string; relrowsecurity: boolean }[];
    };
    expect(result.rows.map((row) => row.relname).toSorted()).toStrictEqual(NAMES.toSorted());
    expect(result.rows.filter((row) => !row.relrowsecurity)).toStrictEqual([]);
  });
});

describe("lectura", () => {
  it.each(NAMES)("fuera de withScope no se ve ninguna fila de %s", async (name) => {
    expect(await countRows(database.db, name)).toBe(0);
  });

  it("un ámbito vacío no ve nada", async () => {
    expect(await visible({})).toStrictEqual({});
  });

  it("con un workspace se ven solo sus filas y sus miembros", async () => {
    expect(await visible({ workspaceId: a.workspaceId })).toStrictEqual({
      workspace: 1,
      membership: 1,
      invitation: 1,
      project: 1,
      repository: 1,
      github_repository: 1,
      repository_checks: 1,
      map_proposal: 1,
      piece_proposal: 1,
      analysis_run: 1,
      analysis_job: 1,
      alert_fix: 1,
      project_task: 1,
      delivery: 1,
      review_draft: 1,
      review_report: 1,
      handover_step: 1,
      api_token: 1,
      app_user: 1,
    });
    const ids = await withScope(database.db, { workspaceId: a.workspaceId }, (tx) =>
      tx.select({ id: schema.project.workspaceId }).from(schema.project),
    );
    expect(ids).toStrictEqual([{ id: a.workspaceId }]);
  });

  it("con una persona se ven su cuenta, sus llaves y sus workspaces, no los proyectos", async () => {
    expect(await visible({ userId: a.userId })).toStrictEqual({
      workspace: 1,
      membership: 1,
      app_user: 1,
      passkey: 1,
      recovery_code: 1,
      user_session: 1,
    });
  });

  it("la lista de GitHub solo la ve su persona en su workspace", async () => {
    const own = { workspaceId: a.workspaceId, userId: a.userId };
    expect(await visible(own)).toMatchObject({ github_offer: 1 });
    expect(await visible({ ...own, userId: b.userId })).not.toHaveProperty("github_offer");
    const insert = withScope(database.db, own, (tx) =>
      tx.insert(schema.githubOffer).values({
        workspaceId: b.workspaceId,
        userId: b.userId,
        githubId: 9,
        installationId: 2,
        fullName: "nova/otra",
        private: true,
        expiresAt: TOMORROW,
      }),
    );
    expect(await errorCode(insert)).toBe(RLS_VIOLATION);
  });

  it("un secreto deja ver solo la fila que lo tiene", async () => {
    expect(await visible({ secretHash: a.tokenHash })).toStrictEqual({ api_token: 1 });
    expect(await visible({ secretHash: a.invitationHash })).toStrictEqual({ invitation: 1 });
    expect(await visible({ secretHash: a.sessionHash })).toStrictEqual({ user_session: 1 });
    expect(await visible({ secretHash: a.challengeHash })).toStrictEqual({ passkey_challenge: 1 });
    expect(await visible({ secretHash: a.codeHash })).toStrictEqual({ recovery_code: 1 });
    expect(await visible({ secretHash: a.jobHash })).toStrictEqual({ analysis_job: 1 });
    expect(await visible({ secretHash: a.fixHash })).toStrictEqual({ alert_fix: 1 });
    expect(await visible({ secretHash: hash() })).toStrictEqual({});
  });

  it("el identificador de una llave deja ver solo esa llave", async () => {
    expect(await visible({ credentialId: a.credentialId })).toStrictEqual({ passkey: 1 });
  });

  it("la cola ve los trabajos y repositorios de todos y nada más, y no los crea ni los borra", async () => {
    expect(await visible({ queue: true })).toStrictEqual({
      alert_fix: 2,
      analysis_job: 2,
      github_repository: 2,
    });
    const changed = await withScope(database.db, { queue: true }, (tx) =>
      tx.update(schema.githubRepository).set({ installationId: 9 }).returning(),
    );
    expect(changed).toStrictEqual([]);
    const deleted = await withScope(database.db, { queue: true }, (tx) =>
      tx.delete(schema.analysisJob).returning(),
    );
    expect(deleted).toStrictEqual([]);
    const insert = withScope(database.db, { queue: true }, (tx) =>
      tx.insert(schema.analysisJob).values({ workspaceId: a.workspaceId, projectId: a.userId }),
    );
    expect(await errorCode(insert)).toBe(RLS_VIOLATION);
  });

  it("el ámbito termina con la transacción, también si falla", async () => {
    await visible({ workspaceId: a.workspaceId, userId: a.userId });
    const failed = withScope(database.db, { workspaceId: a.workspaceId }, () =>
      Promise.reject(new Error("fallo")),
    );
    await expect(failed).rejects.toThrow("fallo");
    expect(await countRows(database.db, "project")).toBe(0);
  });
});

describe("escritura", () => {
  it.each(WORKSPACE_TABLES)("no cambia ni borra filas de %s de otro workspace", async (name) => {
    const table = TABLES[name];
    const touched = await withScope(database.db, { workspaceId: a.workspaceId }, async (tx) => {
      const updated = await tx
        .update(table)
        .set({ workspaceId: b.workspaceId })
        .where(eq(table.workspaceId, b.workspaceId))
        .returning({ id: table.workspaceId });
      const deleted = await tx
        .delete(table)
        .where(eq(table.workspaceId, b.workspaceId))
        .returning({ id: table.workspaceId });
      return updated.length + deleted.length;
    });
    expect(touched).toBe(0);
  });

  it("no crea filas en otro workspace", async () => {
    const insert = withScope(database.db, { workspaceId: a.workspaceId }, (tx) =>
      tx.insert(schema.project).values({ workspaceId: b.workspaceId, name: "Ajeno" }),
    );
    expect(await errorCode(insert)).toBe(RLS_VIOLATION);
  });

  it("no mueve una fila propia a otro workspace", async () => {
    const move = withScope(database.db, { workspaceId: a.workspaceId }, (tx) =>
      tx.update(schema.apiToken).set({ workspaceId: b.workspaceId }),
    );
    expect(await errorCode(move)).toBe(RLS_VIOLATION);
  });

  it("una persona no puede darse acceso ni subirse el rol", async () => {
    const join = withScope(database.db, { userId: a.userId }, (tx) =>
      tx
        .insert(schema.membership)
        .values({ workspaceId: b.workspaceId, userId: a.userId, role: "owner" }),
    );
    expect(await errorCode(join)).toBe(RLS_VIOLATION);
    const promoted = await withScope(database.db, { userId: a.userId }, (tx) =>
      tx.update(schema.membership).set({ role: "owner" }).returning(),
    );
    expect(promoted).toStrictEqual([]);
  });

  it("un workspace no puede cambiar los datos de sus miembros", async () => {
    const renamed = await withScope(database.db, { workspaceId: a.workspaceId }, (tx) =>
      tx.update(schema.appUser).set({ name: "Otra" }).returning(),
    );
    expect(renamed).toStrictEqual([]);
  });

  it("una persona no puede poner una llave ni un código en la cuenta de otra", async () => {
    const values = { name: "x", publicKey: "x", counter: 0, transports: [], backedUp: false };
    const key = withScope(database.db, { userId: a.userId }, (tx) =>
      tx.insert(schema.passkey).values({ ...values, credentialId: hash(), userId: b.userId }),
    );
    const code = withScope(database.db, { userId: a.userId }, (tx) =>
      tx.insert(schema.recoveryCode).values({ codeHash: hash(), userId: b.userId }),
    );
    expect(await Promise.all([errorCode(key), errorCode(code)])).toStrictEqual([
      RLS_VIOLATION,
      RLS_VIOLATION,
    ]);
  });

  it("conocer un secreto no permite cambiar su fila", async () => {
    const extended = await withScope(database.db, { secretHash: a.tokenHash }, (tx) =>
      tx.update(schema.apiToken).set({ revokedAt: null }).returning(),
    );
    expect(extended).toStrictEqual([]);
  });
});

describe("comprobación al arrancar", () => {
  it("acepta el rol de la API", async () => {
    await expect(assertRlsApplies(database.db)).resolves.toBeUndefined();
  });

  it("rechaza al dueño del esquema", async () => {
    await expect(database.asOwner(assertRlsApplies)).rejects.toThrow(RlsError);
  });

  it("rechaza una tabla sin RLS", async () => {
    await database.asOwner((owner) => owner.execute(sql`create table sin_rls (id int)`));
    try {
      await expect(assertRlsApplies(database.db)).rejects.toThrow("hay tablas sin RLS");
    } finally {
      await database.asOwner((owner) => owner.execute(sql`drop table sin_rls`));
    }
  });
});
