import { readFileSync } from "node:fs";

import type { Graph } from "@infra-map/graph-schema";
import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { addAnalysis } from "../db/analyses.ts";
import { createProject } from "../db/projects.ts";
import { analysisRun, membership, projectTask } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson } from "../test/people.ts";

// La salud de cada proyecto en la lista (ADR-064, T9).

const EXAMPLE = JSON.parse(
  readFileSync(
    new URL(import.meta.resolve("@infra-map/graph-schema/examples/nova-store.graph.json")),
    "utf8",
  ),
) as { findings: object[] };

function graphWith(findings: object[]) {
  const result = ingestGraph(JSON.stringify({ ...EXAMPLE, findings }), 1024 * 1024);
  if (!result.ok) throw new Error("el ejemplo no es válido");
  return result.graph;
}
const alert = (severity: string) => ({
  nodeId: "redis",
  lens: "security",
  severity,
  ruleId: "security/env-file",
  message: "Archivo .env",
});

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(() => {
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 * 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: "https://app.example.com" },
  });
});

afterEach(async () => {
  await app.close();
});

async function setup() {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const viewer = await newPerson(database);
  await database.asOwner((db) =>
    db.insert(membership).values({ workspaceId, userId: viewer.userId, role: "viewer" }),
  );
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  const list = async () => {
    const response = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/health`,
      cookies: { "__Host-im_session": viewer.secret },
    });
    expect(response.statusCode).toBe(200);
    return response.json<{ items: unknown[] }>().items;
  };
  return { workspaceId, projectId, list };
}

const NO_TASKS = { open: 0, high: 0, review: 0 };

// El mapa de ejemplo no dice qué reglas se le aplicaron: siempre pide analizarlo otra vez.
describe("salud de los proyectos (ADR-064, T9)", () => {
  it("da la luz del último mapa, y nada si no hay ninguno", async () => {
    const { workspaceId, projectId, list } = await setup();
    expect(await list()).toEqual([{ projectId, report: null, newRules: false, tasks: NO_TASKS }]);
    await addAnalysis(database.db, workspaceId, projectId, graphWith([alert("error")]));
    expect(await list()).toEqual([
      {
        projectId,
        report: { light: "red", problemCount: 1, urgentCount: 1 },
        newRules: true,
        tasks: NO_TASKS,
      },
    ]);
    await addAnalysis(database.db, workspaceId, projectId, graphWith([alert("warn")]));
    expect(await list()).toMatchObject([
      { report: { light: "amber", problemCount: 1, urgentCount: 0 } },
    ]);
  });

  it("un verde solo vale con las reglas de ahora (ADR-070)", async () => {
    const { workspaceId, projectId, list } = await setup();
    const { analysis, ...rest } = EXAMPLE as unknown as Graph;
    const map = async (rules: string[] | undefined) => {
      const coverage = { complete: true, languages: [], gaps: [] };
      const graph = { ...rest, analysis: { ...analysis, rules }, findings: [], coverage };
      const result = ingestGraph(JSON.stringify(graph), 1024 * 1024);
      if (!result.ok) throw new Error("el ejemplo no es válido");
      await addAnalysis(database.db, workspaceId, projectId, result.graph);
    };
    await map(ALERT_RULE_IDS.map(ruleMark));
    expect(await list()).toMatchObject([{ report: { light: "green" }, newRules: false }]);
    // Se guardó en verde, y después llegó una regla nueva.
    await database.asOwner((db) =>
      db
        .update(analysisRun)
        .set({ rules: ["security/env-file"] })
        .where(eq(analysisRun.projectId, projectId)),
    );
    expect(await list()).toMatchObject([{ report: { light: "gray" }, newRules: true }]);
  });

  it("un mapa de antes no tiene luz hasta que se sube otra vez, aunque sea el mismo", async () => {
    const { workspaceId, projectId, list } = await setup();
    const graph = graphWith([alert("warn")]);
    await addAnalysis(database.db, workspaceId, projectId, graph);
    await database.asOwner((db) =>
      db
        .update(analysisRun)
        .set({ light: null, problemCount: null, urgentCount: null })
        .where(eq(analysisRun.projectId, projectId)),
    );
    expect(await list()).toMatchObject([{ report: null }]);
    const again = await addAnalysis(database.db, workspaceId, projectId, graph);
    expect(again.duplicate).toBe(true);
    expect(await list()).toMatchObject([{ report: { light: "amber" } }]);
  });

  it("cuenta solo las tareas sin cerrar, y solo las de su workspace", async () => {
    const [mine, other] = [await setup(), await setup()];
    const task = (more: object) => ({
      workspaceId: mine.workspaceId,
      projectId: mine.projectId,
      kind: "request" as const,
      title: "x",
      ...more,
    });
    await database.asOwner((db) =>
      db
        .insert(projectTask)
        .values([
          task({ priority: "high" }),
          task({ state: "review" }),
          task({ state: "done", priority: "high" }),
          task({ state: "discarded" }),
        ]),
    );
    expect(await mine.list()).toMatchObject([{ tasks: { open: 2, high: 1, review: 1 } }]);
    expect(await other.list()).toMatchObject([{ projectId: other.projectId, tasks: NO_TASKS }]);
  });

  it("solo para personas", async () => {
    const { workspaceId } = await setup();
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read"],
      days: 1,
    });
    const response = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/health`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(403);
  });
});
