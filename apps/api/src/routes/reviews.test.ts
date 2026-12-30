import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  type ReviewDraft,
  type ReviewFinding,
  type ReviewMap,
  withAlerts,
} from "@infra-map/graph-schema/review-report";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { addAnalysis } from "../db/analyses.ts";
import { createProject } from "../db/projects.ts";
import { membership, reviewReport, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { MAX_REVIEWS_PER_PROJECT } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Informe de revisión (ADR-068).

const WEB = "https://web.example.com";
const EXAMPLE = JSON.parse(
  readFileSync(
    new URL(import.meta.resolve("@infra-map/graph-schema/examples/nova-store.graph.json")),
    "utf8",
  ),
) as object;

const alert = (ruleId: string, line: number) => ({
  nodeId: "redis",
  lens: "security",
  severity: "warn",
  ruleId,
  message: "Mensaje del analizador",
  location: { repo: "nova-web", path: "src/config.ts", line },
});
const ENV_FILE = "security/env-file";

function graphWith(findings: object[]) {
  const result = ingestGraph(JSON.stringify({ ...EXAMPLE, findings }), 1024 * 1024);
  if (!result.ok) throw new Error("el ejemplo no es válido");
  return result.graph;
}

const MANUAL: ReviewFinding = {
  id: randomUUID(),
  manual: true,
  title: "Un cliente ve los pedidos de otro",
  risk: "high",
  why: "Quedan a la vista datos de otras personas.",
  evidence: "Probado con dos cuentas.\nsrc/orders.ts:12",
  todo: "Comprobar el dueño del pedido.",
  effort: "medium",
  priority: "now",
  discarded: false,
  discardReason: "",
};

const draftWith = (changes: Partial<ReviewDraft> = {}): ReviewDraft => ({
  projectName: "La tienda de Sol",
  conclusion: "",
  findings: [],
  checked: [],
  ...changes,
});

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
    method: "GET" | "POST" | "PUT" | "DELETE",
    path = "",
    payload?: object,
    person: Person = owner,
  ) =>
    app.inject({
      method,
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/reviews${path}`,
      headers: { origin: WEB },
      cookies: { "__Host-im_session": person.secret },
      ...(payload === undefined ? {} : { payload }),
    });
  const save = (content: ReviewDraft, revision = 0) => call("PUT", "/draft", { revision, content });
  const close = (revision = 1, id = analysisId) => call("POST", "", { analysisId: id, revision });
  return { workspaceId, projectId, analysisId, owner, map, call, save, close };
}

describe("el borrador", () => {
  it("empieza vacío, con los avisos del mapa y dónde están", async () => {
    const { analysisId, call } = await setup([
      alert(ENV_FILE, 1),
      alert(ENV_FILE, 1),
      alert(ENV_FILE, 9),
    ]);
    const response = await call("GET", "/draft");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      analysisId,
      draft: null,
      map: {
        alerts: [
          {
            id: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
            level: "important",
            title: expect.stringContaining("Revisa si") as string,
            places: [
              { path: "src/config.ts", line: 1 },
              { path: "src/config.ts", line: 9 },
            ],
            placeCount: 2,
          },
        ],
        omittedCount: 0,
        notReviewed: expect.arrayContaining(["Inyección SQL"]) as string[],
      },
    });
  });

  it("se guarda a medias, y dos ventanas no se pisan", async () => {
    const { call, save } = await setup();
    const half = draftWith({ findings: [{ ...MANUAL, title: "", effort: null }] });
    expect((await save(half)).json()).toMatchObject({ revision: 1 });
    expect((await save(draftWith())).json()).toMatchObject({ error: "draft_changed" });
    expect((await save(draftWith(), 1)).json()).toMatchObject({ revision: 2 });
    expect((await save(half, 1)).statusCode).toBe(409);
    expect((await call("GET", "/draft")).json()).toMatchObject({
      draft: { revision: 2, content: draftWith() },
    });
  });

  it("no admite claves en ningún texto", async () => {
    const { save } = await setup();
    const secret = `ghp_${"a1".repeat(18)}`;
    const drafts = [
      draftWith({ conclusion: secret }),
      draftWith({ findings: [{ ...MANUAL, evidence: `La clave es ${secret}` }] }),
      draftWith({ findings: [{ ...MANUAL, discardReason: secret }] }),
      draftWith({ checked: [{ topic: "Claves", how: secret }] }),
    ];
    const codes = await Promise.all(drafts.map(async (draft) => (await save(draft)).json()));
    expect(codes).toMatchObject(drafts.map(() => ({ error: "contains_secret" })));
  });
});

describe("cerrar el informe", () => {
  it("queda congelado, y el borrador sigue para el siguiente", async () => {
    const { owner, map, call, save, close } = await setup([alert(ENV_FILE, 3)]);
    const { map: seen } = (await call("GET", "/draft")).json<{ map: ReviewMap }>();
    const { draft } = withAlerts(
      draftWith({
        findings: [MANUAL],
        checked: [{ topic: "Dependencias con fallos conocidos", how: "Con OSV-Scanner." }],
      }),
      seen.alerts,
    );
    const findings = draft.findings.map((item) => ({ ...item, effort: "small" as const }));
    await save({ ...draft, findings });
    const closed = await close();
    expect(closed.statusCode).toBe(201);
    const { id } = closed.json<{ id: string }>();
    await map([]);
    const read = await call("GET", `/${id}`);
    expect(read.json()).toMatchObject({
      version: 1,
      author: "Persona",
      content: {
        projectName: "La tienda de Sol",
        light: "red",
        summary: "Encontramos 2 hallazgos: 1 de riesgo alto y 1 de riesgo medio.",
        findings: [
          { manual: true, title: MANUAL.title, evidence: MANUAL.evidence, places: [] },
          { manual: false, places: [{ path: "src/config.ts", line: 3 }], effort: "small" },
        ],
        checked: [{ topic: "Dependencias con fallos conocidos" }],
        notReviewed: expect.not.arrayContaining(["Dependencias con fallos conocidos"]) as string[],
      },
    });
    expect(read.body).not.toContain(owner.email);
    expect((await call("GET", "/draft")).json()).toMatchObject({ draft: { revision: 1 } });
  });

  it("no se cierra a medias, sin borrador, con otro mapa ni con otra revisión", async () => {
    const { map, save, close } = await setup([alert(ENV_FILE, 3)]);
    expect((await close()).json()).toMatchObject({ error: "draft_changed" });
    // Falta el aviso del mapa.
    await save(draftWith({ findings: [MANUAL] }));
    expect((await close()).json()).toMatchObject({ error: "review_incomplete" });
    const newer = await map([]);
    expect((await close()).json()).toMatchObject({ error: "map_outdated" });
    expect((await close(2, newer)).json()).toMatchObject({ error: "draft_changed" });
    // Con el mapa nuevo ya no falta nada, y los intentos fallidos no gastan número.
    expect((await close(1, newer)).json()).toMatchObject({ version: 1 });
  });

  it("al borrar uno, su número no se repite, y hay un máximo", async () => {
    const { workspaceId, projectId, call, save, close } = await setup();
    await save(draftWith());
    const { id } = (await close()).json<{ id: string }>();
    expect((await call("DELETE", `/${id}`)).statusCode).toBe(204);
    expect((await call("GET", `/${id}`)).statusCode).toBe(404);
    expect((await close()).json()).toMatchObject({ version: 2 });
    const content = {} as (typeof reviewReport.$inferInsert)["content"];
    await database.asOwner((db) =>
      db.insert(reviewReport).values(
        Array.from({ length: MAX_REVIEWS_PER_PROJECT - 1 }, (_, index) => ({
          workspaceId,
          projectId,
          version: 100 + index,
          content,
        })),
      ),
    );
    expect((await close()).json()).toMatchObject({ error: "quota_exceeded" });
  });
});

describe("permisos", () => {
  it("solo un dueño prepara; los demás leen lo cerrado, y otro workspace no ve nada", async () => {
    const { workspaceId, call, save, close } = await setup();
    await save(draftWith());
    const { id } = (await close()).json<{ id: string }>();
    const viewer = await join(workspaceId, "viewer");
    const editor = await join(workspaceId, "editor");
    expect((await call("GET", `/${id}`, undefined, viewer)).statusCode).toBe(200);
    expect((await call("GET", "", undefined, viewer)).json()).toMatchObject({
      items: [{ id, version: 1 }],
    });
    const refused = await Promise.all([
      call("GET", "/draft", undefined, editor),
      call("PUT", "/draft", { revision: 1, content: draftWith() }, editor),
      call("POST", "", { analysisId: randomUUID(), revision: 1 }, editor),
      call("DELETE", `/${id}`, undefined, editor),
    ]);
    expect(refused.map(({ statusCode }) => statusCode)).toStrictEqual([403, 403, 403, 403]);
    const other = await setup();
    expect((await other.call("GET", `/${id}`)).statusCode).toBe(404);
    expect((await other.call("DELETE", `/${id}`)).statusCode).toBe(404);
  });

  it("un token no puede leerlos", async () => {
    const { workspaceId, projectId } = await setup();
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const response = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/reviews`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(403);
  });
});
