import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import type { Graph } from "@infra-map/graph-schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { addAnalysis } from "../db/analyses.ts";
import { createProject } from "../db/projects.ts";
import {
  delivery,
  githubRepository,
  membership,
  project,
  projectTask,
  repositoryChecks,
  type Role,
} from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { deliveryFacts } from "../domain/delivery.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { MAX_DELIVERIES_PER_PROJECT } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Informe de entrega (ADR-065, C5–C8).

const WEB = "https://web.example.com";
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
  location: { repo: "nova-web", path: "secreto/ruta.ts" },
});

const GRAPH = EXAMPLE as unknown as Graph;
const withPostgres = <T extends object>(node: T) => ({ ...node, tech: [{ name: "Postgres" }] });

const TEXTS = {
  intro: "Tu tienda.\nLista para vender.",
  sites: ["https://sol.example.com"],
  support: "hola@example.com",
  warranty: "Tres meses.",
  urgentReason: "",
};

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  database = await testDatabase();
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 * 1024 }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    login: { webOrigin: WEB },
  });
});

afterAll(async () => {
  await app.close();
  await database.close();
});

async function join(workspaceId: string, role: Role): Promise<Person> {
  const person = await newPerson(database);
  await database.asOwner((db) =>
    db.insert(membership).values({ workspaceId, userId: person.userId, role }),
  );
  return person;
}

async function setup(findings: object[] = []) {
  const workspaceId = await createWorkspace(database.db, "Panadería Sol");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "Tienda");
  const map = async (next: object[]) =>
    (await addAnalysis(database.db, workspaceId, projectId, graphWith(next))).analysis.id;
  const analysisId = await map(findings);
  const call = (
    method: "GET" | "POST" | "DELETE",
    path = "",
    payload?: object,
    person: Person = owner,
  ) =>
    app.inject({
      method,
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/deliveries${path}`,
      headers: { origin: WEB },
      cookies: { "__Host-im_session": person.secret },
      ...(payload === undefined ? {} : { payload }),
    });
  const deliver = (body: object = {}) =>
    call("POST", "", {
      analysisId,
      projectName: "La tienda de Sol",
      texts: TEXTS,
      taskIds: [],
      ...body,
    });
  return { workspaceId, projectId, analysisId, owner, map, call, deliver };
}

describe("preparar una entrega", () => {
  it("resume el mapa sin rutas del código, y no guarda nada", async () => {
    const { workspaceId, projectId, analysisId, call } = await setup([alert("warn")]);
    await database.asOwner(async (db) => {
      const repo = { workspaceId, projectId, githubId: 1, installationId: 1 };
      await db.insert(githubRepository).values({ ...repo, fullName: "sol/tienda" });
      const items = [{ id: 1, name: "ci", state: "ok" as const, runId: 1, at: "2026-12-27" }];
      await db.insert(repositoryChecks).values({ workspaceId, projectId, allowed: true, items });
    });
    const response = await call("GET", "/preview");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      analysisId,
      facts: {
        repository: "sol/tienda",
        report: {
          light: "amber",
          problems: [
            {
              ruleId: "security/env-file",
              level: "important",
              title: expect.stringContaining("Revisa si") as string,
              why: expect.any(String) as string,
              placeCount: 1,
            },
          ],
        },
        review: {
          summary: "Hay 1 problema sin resolver, ninguno urgente.",
          notReviewed: expect.arrayContaining(["Inyección SQL"]) as string[],
        },
        services: [{ name: "Stripe" }, { name: "AWS" }],
        databases: [{ name: "PostgreSQL" }, { name: "Redis" }],
        checks: [{ name: "ci", state: "ok" }],
      },
    });
    expect(response.body).not.toContain("secreto/ruta.ts");
    expect((await call("GET")).json()).toEqual({ items: [] });
  });

  it("sin una base de datos dibujada, dice la que usa el código", async () => {
    const nodes = GRAPH.nodes
      .filter((node) => node.kind !== "database")
      .map((node) => (node.kind === "backend" ? withPostgres(node) : node));
    const known = { repository: null, commitSha: null, checks: [] };
    const { databases } = deliveryFacts({ ...GRAPH, nodes }, known);
    expect(databases).toEqual([
      { id: "tech:Postgres", name: "Postgres", kind: "database", tech: [] },
    ]);
  });

  it("sin mapa no se puede", async () => {
    const { workspaceId, owner } = await setup();
    const { id } = await createProject(database.db, workspaceId, "Vacío");
    const response = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects/${id}/deliveries/preview`,
      cookies: { "__Host-im_session": owner.secret },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("guardar una entrega", () => {
  it("queda congelada aunque cambien el mapa, el nombre y las tareas", async () => {
    const { workspaceId, projectId, owner, map, call, deliver } = await setup();
    const [task] = await database.asOwner((db) =>
      db
        .insert(projectTask)
        .values({
          workspaceId,
          projectId,
          kind: "request",
          title: "Carrito",
          detail: "Nota interna",
        })
        .returning({ id: projectTask.id }),
    );
    const created = await deliver({ taskIds: [task!.id] });
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();
    await map([alert("error")]);
    await database.asOwner(async (db) => {
      await db.update(project).set({ name: "Otro" }).where(eq(project.id, projectId));
      await db.delete(projectTask).where(eq(projectTask.id, task!.id));
    });
    const read = await call("GET", `/${id}`);
    expect(read.json()).toMatchObject({
      version: 1,
      author: "Persona",
      content: {
        projectName: "La tienda de Sol",
        texts: TEXTS,
        facts: { report: { problemCount: 0 } },
        tasks: [{ title: "Carrito", state: "pending" }],
      },
    });
    expect(read.body).not.toContain("Nota interna");
    expect(read.body).not.toContain(owner.email);
  });

  it("guarda qué cambió desde otra entrega, aunque esa se borre", async () => {
    const { map, call, deliver } = await setup([alert("warn")]);
    const { id: sinceId } = (await deliver()).json<{ id: string }>();
    const analysisId = await map([]);
    const changes = {
      version: 1,
      parts: { added: [], removed: [], renamed: [] },
      problems: { added: [], gone: [{ ruleId: "security/env-file" }], moved: [] },
      sameAnalyzer: null,
    };
    const preview = await call("GET", "/preview");
    expect(preview.json()).toMatchObject({ comparisons: [{ id: sinceId, changes }] });
    const created = await deliver({ analysisId, sinceId });
    expect(created.statusCode).toBe(201);
    expect((await call("DELETE", `/${sinceId}`)).statusCode).toBe(204);
    const read = await call("GET", `/${created.json<{ id: string }>().id}`);
    expect(read.json()).toMatchObject({ content: { changes } });
    // La borrada ya no sirve para comparar, y sin elegir ninguna no se compara.
    expect((await deliver({ analysisId, sinceId })).statusCode).toBe(404);
    const alone = (await deliver({ analysisId })).json<{ id: string }>();
    expect((await call("GET", `/${alone.id}`)).json()).not.toHaveProperty("content.changes");
  });

  it("no se compara con la entrega de otro proyecto", async () => {
    const other = await setup();
    const { id: sinceId } = (await other.deliver()).json<{ id: string }>();
    const { deliver } = await setup();
    expect((await deliver({ sinceId })).statusCode).toBe(404);
  });

  it("si hay un mapa más nuevo que el revisado, no se guarda", async () => {
    const { map, deliver } = await setup();
    await map([alert("warn")]);
    expect((await deliver()).json()).toMatchObject({ error: "map_outdated" });
  });

  it("con problemas urgentes pide el motivo", async () => {
    const { deliver } = await setup([alert("error")]);
    expect((await deliver()).json()).toMatchObject({ error: "reason_required" });
    const blank = await deliver({ texts: { ...TEXTS, urgentReason: " \n" } });
    expect(blank.json()).toMatchObject({ error: "reason_required" });
    const texts = { ...TEXTS, urgentReason: "Se arregla el lunes." };
    expect((await deliver({ texts })).statusCode).toBe(201);
  });

  it.each([
    ["una clave en el texto", { support: `ghp_${"a".repeat(36)}` }],
    ["una contraseña en una dirección", { sites: ["https://ana:clave@sol.example.com"] }],
  ])("rechaza %s", async (_name, change) => {
    const { deliver } = await setup();
    const response = await deliver({ texts: { ...TEXTS, ...change } });
    expect(response.json()).toMatchObject({ error: "contains_secret" });
  });

  it.each([["javascript:alert(1)"], ["https://"], ["https://a b"]])(
    "rechaza la dirección %s",
    async (site) => {
      const { deliver } = await setup();
      expect((await deliver({ texts: { ...TEXTS, sites: [site] } })).statusCode).toBe(400);
    },
  );

  it("no admite una tarea de otro proyecto", async () => {
    const { deliver } = await setup();
    expect((await deliver({ taskIds: [randomUUID()] })).statusCode).toBe(404);
  });

  it("no repite el número de una borrada, y una rechazada no gasta número", async () => {
    const { call, deliver } = await setup();
    await deliver();
    const { id } = (await deliver()).json<{ id: string }>();
    expect((await call("DELETE", `/${id}`)).statusCode).toBe(204);
    expect((await call("DELETE", `/${id}`)).statusCode).toBe(404);
    expect((await deliver({ analysisId: randomUUID() })).statusCode).toBe(409);
    expect((await deliver()).json()).toMatchObject({ version: 3 });
    const list = (await call("GET")).json<{ items: { version: number }[] }>();
    expect(list.items.map((item) => item.version)).toEqual([3, 1]);
  });

  it("tiene un máximo por proyecto", async () => {
    const { workspaceId, projectId, deliver, call } = await setup();
    const { id } = (await deliver()).json<{ id: string }>();
    await database.asOwner(async (db) => {
      const [first] = await db.select().from(delivery).where(eq(delivery.id, id));
      await db.insert(delivery).values(
        Array.from({ length: MAX_DELIVERIES_PER_PROJECT - 1 }, (_, i) => ({
          workspaceId,
          projectId,
          version: 100 + i,
          content: first!.content,
        })),
      );
    });
    expect((await deliver()).json()).toMatchObject({ error: "quota_exceeded" });
    expect((await call("GET")).statusCode).toBe(200);
  });
});

const manual = (risk: "high" | "medium" | "low", title = "Pedidos a la vista") => ({
  id: randomUUID(),
  manual: true,
  title,
  risk,
  why: "Se ven datos de otros.",
  evidence: "secreto/ruta.ts",
  todo: "Comprobar el dueño.",
  effort: "small",
  priority: "now",
  discarded: false,
  discardReason: "",
});

/** Cierra una revisión con los avisos del mapa y los hallazgos dados. */
async function review(
  { workspaceId, projectId, owner }: Awaited<ReturnType<typeof setup>>,
  findings: object[],
  more: { alertRisk?: string; checked?: object[]; discard?: boolean } = {},
) {
  const send = (method: "GET" | "PUT" | "POST", path: string, payload?: object) =>
    app.inject({
      method,
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/reviews${path}`,
      headers: { origin: WEB },
      cookies: { "__Host-im_session": owner.secret },
      ...(payload === undefined ? {} : { payload }),
    });
  const { analysisId, map, draft } = (await send("GET", "/draft")).json<{
    analysisId: string;
    map: { alerts: { id: string; title: string }[] };
    draft: { revision: number } | null;
  }>();
  const alerts = map.alerts.map(({ id, title }) =>
    Object.assign(manual("medium", title), {
      id,
      manual: false,
      risk: more.alertRisk ?? "medium",
      discarded: more.discard ?? false,
      discardReason: more.discard ? "Es un ejemplo." : "",
    }),
  );
  const content = {
    projectName: "Sol",
    conclusion: "",
    findings: [...alerts, ...findings],
    checked: more.checked ?? [],
  };
  const revision = draft?.revision ?? 0;
  expect((await send("PUT", "/draft", { revision, content })).statusCode).toBe(200);
  const closed = await send("POST", "", { analysisId, revision: revision + 1 });
  expect(closed.statusCode).toBe(201);
}

describe("los hallazgos de la última revisión (ADR-070)", () => {
  type Preview = { facts: ReturnType<typeof deliveryFacts> };
  const previewOf = async ({ call }: Awaited<ReturnType<typeof setup>>) => {
    const response = await call("GET", "/preview");
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("secreto/ruta.ts");
    return response.json<Preview>().facts;
  };

  it("un riesgo alto sin resolver la pone en rojo y pide el motivo, hasta cerrar otra sin él", async () => {
    const sun = await setup();
    await review(sun, [manual("low", "Textos"), manual("high")], {
      checked: [{ topic: "Inyección SQL", how: "A mano." }],
    });
    const facts = await previewOf(sun);
    expect(facts).toMatchObject({
      report: {
        light: "red",
        problemCount: 1,
        urgentCount: 1,
        improvementCount: 1,
        problems: [
          { ruleId: null, level: "urgent", title: "Pedidos a la vista", placeCount: 0 },
          { level: "improvement", title: "Textos" },
        ],
      },
      review: { summary: "Hay 1 problema sin resolver, 1 urgente." },
      lastReview: {
        version: 1,
        checked: [{ topic: "Inyección SQL" }],
      },
    });
    expect(facts.review?.notReviewed).not.toContain("Inyección SQL");
    expect((await sun.deliver()).json()).toMatchObject({ error: "reason_required" });

    await review(sun, []);
    const later = await previewOf(sun);
    expect(later.report.light).toBe("gray");
    expect(later.report.problems).toEqual([]);
    expect(later.lastReview).toMatchObject({ version: 2 });
    expect((await sun.deliver()).statusCode).toBe(201);
  });

  it("uno medio la pone en amarillo y uno bajo se dice sin cambiar la luz", async () => {
    const sun = await setup();
    await review(sun, [manual("medium")]);
    expect((await previewOf(sun)).report.light).toBe("amber");
    await review(sun, [manual("low")]);
    const { report, review: text } = await previewOf(sun);
    expect(report).toMatchObject({ light: "gray", problemCount: 0, improvementCount: 1 });
    expect(text?.summary).toMatch(/^Sin avisos importantes/);
  });

  it("un aviso del mapa no se cuenta dos veces, y deja de contar si el mapa ya no lo da", async () => {
    const sun = await setup([alert("warn")]);
    await review(sun, []);
    expect(await previewOf(sun)).toMatchObject({
      report: { light: "amber", problemCount: 1, problems: [{ level: "important" }] },
    });
    // La persona lo vio más grave que el mapa.
    await review(sun, [], { alertRisk: "high" });
    expect(await previewOf(sun)).toMatchObject({
      report: { light: "red", problemCount: 1, urgentCount: 1, problems: [{ level: "urgent" }] },
    });
    await sun.map([]);
    expect(await previewOf(sun)).toMatchObject({
      report: { light: "gray", problemCount: 0, problems: [] },
    });
  });

  it("un aviso descartado no sale como problema ni como mejora, salvo que aparezca en más lugares", async () => {
    const sun = await setup([alert("error")]);
    await review(sun, [manual("low", "Textos")], { discard: true });
    const facts = await previewOf(sun);
    expect(facts).toMatchObject({
      report: { light: "gray", problemCount: 0, urgentCount: 0, improvementCount: 1 },
      lastReview: { discardedCount: 1 },
    });
    expect(facts.report.problems.map(({ title }) => title)).toEqual(["Textos"]);
    // No pide el motivo de entregar con algo urgente.
    expect((await sun.deliver()).statusCode).toBe(201);

    const at = (path: string) => ({ ...alert("error"), location: { repo: "nova-web", path } });
    await sun.map([at("a/.env"), at("b/.env")]);
    expect(await previewOf(sun)).toMatchObject({
      report: { light: "red", problemCount: 1 },
      lastReview: { discardedCount: 0 },
    });
  });

  it("en «qué cambió», un aviso descartado va aparte de los que el mapa ya no da", async () => {
    const root = { ...alert("warn"), ruleId: "deployment/docker-root", lens: "deployment" };
    const sun = await setup([alert("warn"), root]);
    expect((await sun.deliver()).statusCode).toBe(201);
    await sun.map([alert("warn")]);
    await review(sun, [], { discard: true });
    const { comparisons } = (await sun.call("GET", "/preview")).json<{
      comparisons: { changes: { problems: object } }[];
    }>();
    expect(comparisons[0]!.changes.problems).toMatchObject({
      added: [],
      gone: [{ ruleId: "deployment/docker-root" }],
      discarded: [{ ruleId: "security/env-file" }],
      moved: [],
    });
  });

  it("la lista lleva cada problema una vez, y los totales salen de ella", async () => {
    const sun = await setup([
      alert("warn"),
      { ...alert("warn"), ruleId: "deployment/docker-root", lens: "deployment" },
    ]);
    const { report: before } = await previewOf(sun);
    const [known] = before.problems;
    // Uno repite a mano un aviso del mapa, con otro riesgo; otro está escrito dos veces.
    await review(sun, [
      manual("high", ` ${known!.title!.toUpperCase()} `),
      manual("medium"),
      manual("low"),
    ]);
    const { report } = await previewOf(sun);
    const titles = report.problems.map(({ title }) => title!.trim().toLowerCase());
    expect(new Set(titles).size).toBe(titles.length);
    expect(report.problems.map(({ level }) => level)).toEqual(["urgent", "important", "important"]);
    expect(report).toMatchObject({ problemCount: 3, urgentCount: 1, improvementCount: 0 });
  });
});

describe("quién puede", () => {
  it("los demás miembros solo leen", async () => {
    const { workspaceId, call, deliver, analysisId } = await setup();
    const { id } = (await deliver()).json<{ id: string }>();
    const [editor, viewer] = [await join(workspaceId, "editor"), await join(workspaceId, "viewer")];
    const body = { analysisId, texts: TEXTS, taskIds: [] };
    expect((await call("GET", `/${id}`, undefined, viewer)).statusCode).toBe(200);
    expect((await call("GET", "/preview", undefined, editor)).statusCode).toBe(403);
    expect((await call("POST", "", body, editor)).statusCode).toBe(403);
    expect((await call("DELETE", `/${id}`, undefined, editor)).statusCode).toBe(403);
    expect((await call("GET", `/${id}`, undefined, await newPerson(database))).statusCode).toBe(
      404,
    );
  });

  it("un token no las lee", async () => {
    const { workspaceId, projectId } = await setup();
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const response = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/deliveries`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(403);
  });
});
