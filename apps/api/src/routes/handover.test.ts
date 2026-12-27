import { readFileSync } from "node:fs";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { addAnalysis } from "../db/analyses.ts";
import { createProject } from "../db/projects.ts";
import { handoverStep, membership, project, type Role } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { ingestGraph } from "../domain/ingest.ts";
import { MAX_HANDOVER_ACCOUNTS } from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { newPerson, type Person } from "../test/people.ts";

// Traspaso guiado (ADR-065, C9 y C10).

const WEB = "https://web.example.com";
const EXAMPLE = readFileSync(
  new URL(import.meta.resolve("@infra-map/graph-schema/examples/nova-store.graph.json")),
  "utf8",
);
const DONE = { state: "done", note: "" };

interface Item {
  id: string | null;
  name: string;
  state: string;
  note: string;
  closedAt: string | null;
}
interface Body {
  steps: (Item & { step: string })[];
  accounts: Item[];
}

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

async function setup({ withMap = true } = {}) {
  const workspaceId = await createWorkspace(database.db, "Panadería Sol");
  const owner = await join(workspaceId, "owner");
  const { id: projectId } = await createProject(database.db, workspaceId, "Tienda");
  if (withMap) {
    const result = ingestGraph(EXAMPLE, 1024 * 1024);
    if (!result.ok) throw new Error("el ejemplo no es válido");
    await addAnalysis(database.db, workspaceId, projectId, result.graph);
  }
  const call = (
    method: "GET" | "PUT" | "DELETE",
    path = "",
    payload?: object,
    person: Person = owner,
  ) =>
    app.inject({
      method,
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/handover${path}`,
      headers: { origin: WEB },
      cookies: { "__Host-im_session": person.secret },
      ...(payload === undefined ? {} : { payload }),
    });
  const read = async () => (await call("GET")).json<Body>();
  return { workspaceId, projectId, owner, call, read };
}

describe("ver el traspaso", () => {
  it("empieza con todos los pasos pendientes y las cuentas del mapa", async () => {
    const { read } = await setup();
    const { steps, accounts } = await read();
    expect(steps.map((item) => item.step)).toEqual([
      "before",
      "code",
      "keys",
      "access",
      "protection",
      "map",
    ]);
    expect(new Set(steps.map((item) => item.state))).toEqual(new Set(["pending"]));
    expect(accounts).toMatchObject([
      { id: null, name: "Stripe", fromMap: true, state: "pending" },
      { id: null, name: "AWS", fromMap: true, state: "pending" },
      { id: null, name: "PostgreSQL", fromMap: true, state: "pending" },
      { id: null, name: "Redis", fromMap: true, state: "pending" },
    ]);
  });

  it("sin mapa se puede empezar igual", async () => {
    const { read } = await setup({ withMap: false });
    expect(await read()).toMatchObject({ accounts: [] });
  });
});

describe("marcar el traspaso", () => {
  it("un paso guarda quién y cuándo, y cambiar solo la nota no lo mueve", async () => {
    const { call, read, owner } = await setup();
    const marked = await call("PUT", "/steps/code", DONE);
    expect(marked.statusCode).toBe(200);
    expect(marked.json<Body>().steps[1]).toMatchObject({ state: "done", closedBy: "Persona" });
    expect(marked.body).not.toContain(owner.email);
    const { closedAt } = marked.json<Body>().steps[1]!;
    await call("PUT", "/steps/code", { state: "done", note: "Aceptado" });
    expect((await read()).steps[1]).toMatchObject({ note: "Aceptado", closedAt });
    await call("PUT", "/steps/code", { state: "pending", note: "" });
    expect((await read()).steps[1]).toMatchObject({ closedAt: null, closedBy: null });
  });

  it("una cuenta del mapa no se repite y una propia se añade y se quita", async () => {
    const { call, read } = await setup();
    await call("PUT", "/accounts", { name: "Stripe", ...DONE });
    await call("PUT", "/accounts", { name: "Dominio", state: "pending", note: "" });
    const { accounts } = await read();
    expect(accounts.map((item) => [item.name, item.state])).toEqual([
      ["Stripe", "done"],
      ["AWS", "pending"],
      ["PostgreSQL", "pending"],
      ["Redis", "pending"],
      ["Dominio", "pending"],
    ]);
    expect((await call("DELETE", `/accounts/${accounts[0]!.id}`)).statusCode).toBe(204);
    expect((await call("DELETE", `/accounts/${accounts[4]!.id}`)).statusCode).toBe(204);
    expect((await call("DELETE", `/accounts/${accounts[4]!.id}`)).statusCode).toBe(404);
    expect((await read()).accounts.map((item) => item.state)).toEqual([
      "pending",
      "pending",
      "pending",
      "pending",
    ]);
  });

  it("no guarda claves, ni pasos que no existen", async () => {
    const { call, read } = await setup();
    const key = `AKIA${"A1B2C3D4E5F6G7H8"}`;
    const inNote = await call("PUT", "/steps/keys", { state: "done", note: `es ${key}` });
    expect(inNote.statusCode).toBe(422);
    expect(inNote.json()).toMatchObject({ error: "contains_secret" });
    expect((await call("PUT", "/accounts", { name: key, ...DONE })).statusCode).toBe(422);
    expect((await call("PUT", "/steps/account", DONE)).statusCode).toBe(400);
    expect((await call("PUT", "/accounts", { name: " ", ...DONE })).statusCode).toBe(400);
    expect((await read()).steps[2]).toMatchObject({ state: "pending", note: "" });
  });

  it("tiene un máximo de cuentas, y las que están se siguen marcando", async () => {
    const { workspaceId, projectId, call } = await setup();
    await database.asOwner((db) =>
      db.insert(handoverStep).values(
        Array.from({ length: MAX_HANDOVER_ACCOUNTS }, (_, index) => ({
          workspaceId,
          projectId,
          step: "account" as const,
          account: `Cuenta ${index}`,
        })),
      ),
    );
    const extra = await call("PUT", "/accounts", { name: "Otra", ...DONE });
    expect(extra.json()).toMatchObject({ error: "quota_exceeded" });
    expect((await call("PUT", "/accounts", { name: "Cuenta 0", ...DONE })).statusCode).toBe(200);
    expect((await call("PUT", "/steps/map", DONE)).statusCode).toBe(200);
  });
});

describe("quién puede", () => {
  it("un editor o un lector lo ven, pero solo un dueño marca", async () => {
    const { workspaceId, call } = await setup();
    const editor = await join(workspaceId, "editor");
    const viewer = await join(workspaceId, "viewer");
    expect((await call("GET", "", undefined, viewer)).statusCode).toBe(200);
    expect((await call("GET", "", undefined, editor)).statusCode).toBe(200);
    expect((await call("PUT", "/steps/code", DONE, editor)).statusCode).toBe(403);
    expect((await call("PUT", "/accounts", { name: "X", ...DONE }, editor)).statusCode).toBe(403);
  });

  it("un token no entra, y el proyecto de otro workspace no existe", async () => {
    const { workspaceId, projectId } = await setup();
    const { token } = await createToken(database.db, {
      workspaceId,
      name: "ci",
      scopes: ["read", "write"],
      days: 1,
    });
    const asToken = await app.inject({
      method: "GET",
      url: `/v1/workspaces/${workspaceId}/projects/${projectId}/handover`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(asToken.statusCode).toBe(403);
    const other = await setup();
    const foreign = `/v1/workspaces/${other.workspaceId}/projects/${projectId}/handover`;
    const options = {
      headers: { origin: WEB },
      cookies: { "__Host-im_session": other.owner.secret },
    };
    expect((await app.inject({ method: "GET", url: foreign, ...options })).statusCode).toBe(404);
    const put = { method: "PUT", url: `${foreign}/steps/code`, payload: DONE, ...options } as const;
    expect((await app.inject(put)).statusCode).toBe(404);
  });

  it("se borra con su proyecto", async () => {
    const { projectId, call } = await setup();
    await call("PUT", "/steps/code", DONE);
    const left = await database.asOwner(async (db) => {
      await db.delete(project).where(eq(project.id, projectId));
      return db.select().from(handoverStep).where(eq(handoverStep.projectId, projectId));
    });
    expect(left).toEqual([]);
  });
});
