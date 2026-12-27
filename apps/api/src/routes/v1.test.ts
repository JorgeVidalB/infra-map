import { readFile } from "node:fs/promises";

import type { Graph } from "@infra-map/graph-schema";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { hashToken } from "../auth/token.ts";
import { analysisRun, apiToken, repository } from "../db/schema.ts";
import { revokeToken } from "../db/tokens.ts";
import { createWorkspace } from "../db/workspaces.ts";
import {
  MAX_ANALYSES_PER_PROJECT,
  MAX_PROJECTS_PER_WORKSPACE,
  WRITE_RATE_PER_MINUTE,
} from "../domain/limits.ts";
import { createToken } from "../domain/tokens.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";

// Rutas /v1 de la tarea 6.2 (ADR-033) contra la base real de los tests.

const GRAPH_MAX_BYTES = 64 * 1024;
const EXAMPLE_URL = new URL(
  "../../../../packages/graph-schema/examples/nova-store.graph.json",
  import.meta.url,
);

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let example: string;

interface Tenant {
  readonly workspaceId: string;
  readonly token: string;
  readonly tokenId: string;
  readonly base: string;
}

async function newTenant(scopes: ("read" | "write")[] = ["read", "write"]): Promise<Tenant> {
  const workspaceId = await createWorkspace(database.db, "Workspace");
  const { token, tokenId } = await createToken(database.db, {
    workspaceId,
    name: "test",
    scopes,
    days: 1,
  });
  return { workspaceId, token, tokenId, base: `/v1/workspaces/${workspaceId}` };
}

async function withToken(
  tenant: Tenant,
  token: string,
  scopes: ("read" | "write")[],
): Promise<Tenant> {
  const created = await createToken(database.db, {
    workspaceId: tenant.workspaceId,
    name: "otro",
    scopes,
    days: 1,
  });
  return { ...tenant, token: token === "" ? created.token : token, tokenId: created.tokenId };
}

function auth(tenant: Tenant): Record<string, string> {
  return { authorization: `Bearer ${tenant.token}` };
}

async function newProject(tenant: Tenant, name = "Nova Store"): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: `${tenant.base}/projects`,
    headers: auth(tenant),
    payload: { name },
  });
  return (response.json() as { id: string }).id;
}

function upload(tenant: Tenant, projectId: string, payload: string) {
  return app.inject({
    method: "POST",
    url: `${tenant.base}/projects/${projectId}/analyses`,
    headers: { ...auth(tenant), "content-type": "application/json" },
    payload,
  });
}

beforeAll(async () => {
  database = await testDatabase();
  app = buildApp({ logLevel: "silent", graphMaxBytes: GRAPH_MAX_BYTES }, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
  });
  example = await readFile(EXAMPLE_URL, "utf8");
});

afterAll(async () => {
  await app.close();
  await database.close();
});

describe("autenticación", () => {
  it("sin token responde 401 con WWW-Authenticate", async () => {
    const tenant = await newTenant();
    const response = await app.inject({ method: "GET", url: `${tenant.base}/projects` });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toStrictEqual({ error: "unauthorized" });
    expect(response.headers["www-authenticate"]).toBe('Bearer realm="infra-map"');
  });

  it.each([
    ["sin Bearer", (t: string) => t],
    ["con otro esquema", (t: string) => `Basic ${t}`],
    ["con un carácter de más", (t: string) => `Bearer ${t}x`],
    ["inventado", () => `Bearer im_${"A".repeat(43)}`],
  ])("rechaza un token %s", async (_label, header) => {
    const tenant = await newTenant();
    const response = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects`,
      headers: { authorization: header(tenant.token) },
    });
    expect(response.statusCode).toBe(401);
  });

  it("rechaza un token revocado", async () => {
    const tenant = await newTenant();
    expect(await revokeToken(database.db, tenant.workspaceId, tenant.tokenId)).toBe(true);
    const response = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects`,
      headers: auth(tenant),
    });
    expect(response.statusCode).toBe(401);
  });

  it("rechaza un token caducado", async () => {
    const tenant = await newTenant();
    const token = `im_${"c".repeat(43)}`;
    await database.asOwner((owner) =>
      owner.insert(apiToken).values({
        workspaceId: tenant.workspaceId,
        name: "viejo",
        tokenHash: hashToken(token),
        scopes: ["read"],
        createdAt: new Date("2025-01-01T00:00:00Z"),
        expiresAt: new Date("2025-02-01T00:00:00Z"),
      }),
    );
    const response = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(401);
  });

  it("un workspace ajeno responde 404, como si no existiera", async () => {
    const a = await newTenant();
    const b = await newTenant();
    const response = await app.inject({
      method: "GET",
      url: `${b.base}/projects`,
      headers: auth(a),
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual({ error: "not_found" });
  });

  it("un token de solo lectura no puede escribir (403)", async () => {
    const reader = await withToken(await newTenant(), "", ["read"]);
    const response = await app.inject({
      method: "POST",
      url: `${reader.base}/projects`,
      headers: auth(reader),
      payload: { name: "X" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toStrictEqual({ error: "forbidden" });
  });

  it("no lee el cuerpo de una subida sin token", async () => {
    const tenant = await newTenant();
    const response = await app.inject({
      method: "POST",
      url: `${tenant.base}/projects/00000000-0000-4000-8000-000000000000/analyses`,
      headers: { "content-type": "application/json" },
      payload: "x".repeat(GRAPH_MAX_BYTES * 2),
    });
    expect(response.statusCode).toBe(401);
  });
});

describe("proyectos", () => {
  it("crea, lista y lee proyectos", async () => {
    const tenant = await newTenant();
    const created = await app.inject({
      method: "POST",
      url: `${tenant.base}/projects`,
      headers: auth(tenant),
      payload: { name: "Nova Store" },
    });
    expect(created.statusCode).toBe(201);
    const project = created.json() as { id: string; name: string };
    expect(project.name).toBe("Nova Store");
    const list = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects`,
      headers: auth(tenant),
    });
    expect((list.json() as { items: unknown[] }).items).toStrictEqual([created.json()]);
    const one = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${project.id}`,
      headers: auth(tenant),
    });
    expect(one.json()).toStrictEqual(created.json());
  });

  it("no repite nombres en un workspace (409 already_exists)", async () => {
    const tenant = await newTenant();
    await newProject(tenant);
    const again = await app.inject({
      method: "POST",
      url: `${tenant.base}/projects`,
      headers: auth(tenant),
      payload: { name: "Nova Store" },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toStrictEqual({ error: "already_exists" });
  });

  it.each(["", " espacios ", "a\u0000b", "x".repeat(101)])(
    "rechaza el nombre %j con 400",
    async (name) => {
      const tenant = await newTenant();
      const response = await app.inject({
        method: "POST",
        url: `${tenant.base}/projects`,
        headers: auth(tenant),
        payload: { name },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toStrictEqual({ error: "bad_request" });
    },
  );

  it("un proyecto de otro workspace no existe para este token", async () => {
    const a = await newTenant();
    const b = await newTenant();
    const foreign = await newProject(b);
    const response = await app.inject({
      method: "GET",
      url: `${a.base}/projects/${foreign}`,
      headers: auth(a),
    });
    expect(response.statusCode).toBe(404);
  });

  it(`aplica la cuota de ${MAX_PROJECTS_PER_WORKSPACE} proyectos (409 quota_exceeded)`, async () => {
    const tenant = await newTenant();
    for (let i = 0; i < MAX_PROJECTS_PER_WORKSPACE; i++) {
      // oxlint-disable-next-line no-await-in-loop -- las altas van en serie a propósito
      await newProject(tenant, `P${i}`);
    }
    const response = await app.inject({
      method: "POST",
      url: `${tenant.base}/projects`,
      headers: auth(tenant),
      payload: { name: "Uno más" },
    });
    expect(response.json()).toStrictEqual({ error: "quota_exceeded" });
  });
});

describe("análisis", () => {
  it("sube un grafo, lo deduplica y crea los repositorios", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const first = await upload(tenant, projectId, example);
    expect(first.statusCode).toBe(201);
    const body = first.json() as {
      analysis: { id: string; sizeBytes: number };
      duplicate: boolean;
    };
    expect(body.duplicate).toBe(false);
    expect(body.analysis.sizeBytes).toBe(Buffer.byteLength(example));
    const again = await upload(tenant, projectId, example);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toStrictEqual({ ...body, duplicate: true });
    const repos = await database.asOwner((owner) =>
      owner
        .select({ name: repository.name })
        .from(repository)
        .where(
          and(eq(repository.workspaceId, tenant.workspaceId), eq(repository.projectId, projectId)),
        ),
    );
    const sources = (JSON.parse(example) as { analysis: { sources: { name: string }[] } }).analysis
      .sources;
    expect(repos.map((r) => r.name).toSorted()).toStrictEqual(
      sources.map((s) => s.name).toSorted(),
    );
  });

  it("devuelve el último grafo y el de un análisis, con ETag", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const uploaded = (await upload(tenant, projectId, example)).json() as {
      analysis: { id: string };
    };
    const latest = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/graph`,
      headers: auth(tenant),
    });
    expect(latest.statusCode).toBe(200);
    expect(latest.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(latest.headers["cache-control"]).toBe("private, no-cache");
    expect(latest.json()).toStrictEqual(JSON.parse(example));
    const etag = latest.headers["etag"];
    expect(etag).toBe(`"${uploaded.analysis.id}"`);
    const cached = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/graph`,
      headers: { ...auth(tenant), "if-none-match": String(etag) },
    });
    expect(cached.statusCode).toBe(304);
    const byId = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/analyses/${uploaded.analysis.id}/graph`,
      headers: auth(tenant),
    });
    expect(byId.json()).toStrictEqual(JSON.parse(example));
  });

  it("lista los análisis sin el grafo, del más reciente al más antiguo", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    await upload(tenant, projectId, example);
    const second = JSON.parse(example) as { analysis: { generatedAt: string } };
    second.analysis.generatedAt = "2030-01-01T00:00:00Z";
    const latest = (await upload(tenant, projectId, JSON.stringify(second))).json() as {
      analysis: { id: string };
    };
    const list = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/analyses?limit=1`,
      headers: auth(tenant),
    });
    const items = (list.json() as { items: { id: string }[] }).items;
    expect(items.map((item) => item.id)).toStrictEqual([latest.analysis.id]);
    expect(items[0]).not.toHaveProperty("graph");
  });

  it("guarda con cada mapa qué cambió respecto al anterior (ADR-066)", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    await upload(tenant, projectId, example);
    const next = JSON.parse(example) as Graph;
    next.analysis.generator.version = "1.0.0+abc";
    const [node] = next.nodes;
    const [edge] = next.edges;
    next.nodes.push({ ...node!, id: "nueva", name: "Nueva" });
    next.edges.push({ ...edge!, to: "nueva" });
    next.nodes[1]!.name = "Otro nombre";
    await upload(tenant, projectId, JSON.stringify(next));
    const list = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/analyses`,
      headers: auth(tenant),
    });
    const { items } = list.json() as { items: Record<string, unknown>[] };
    expect(items.map(({ changes }) => changes)).toStrictEqual([
      {
        nodesAdded: 1,
        nodesRemoved: 0,
        nodesChanged: 1,
        edgesAdded: 1,
        edgesRemoved: 0,
        problemsAdded: 0,
        problemsRemoved: 0,
      },
      null,
    ]);
    expect(items[0]).toMatchObject({
      analyzerVersion: "1.0.0+abc",
      commitSha: null,
      report: { urgentCount: expect.any(Number) as number },
    });
  });

  it("un proyecto sin análisis no tiene grafo (404)", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const response = await app.inject({
      method: "GET",
      url: `${tenant.base}/projects/${projectId}/graph`,
      headers: auth(tenant),
    });
    expect(response.statusCode).toBe(404);
  });

  it("un grafo inválido da 422 con los problemas, sin citar el contenido", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const response = await upload(tenant, projectId, '{"schemaVersion": "s3cr3t-value"}');
    expect(response.statusCode).toBe(422);
    const body = response.json() as { error: string; issues: unknown[] };
    expect(body.error).toBe("invalid_graph");
    expect(body.issues.length).toBeGreaterThan(0);
    expect(response.body).not.toContain("s3cr3t");
  });

  it("un JSON roto da 422 sin citarlo", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const response = await upload(tenant, projectId, '{"secreto": "s3cr3t-value"');
    expect(response.statusCode).toBe(422);
    expect(response.body).not.toContain("s3cr3t");
  });

  it("un grafo por encima del límite da 413", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const response = await upload(tenant, projectId, `"${"x".repeat(GRAPH_MAX_BYTES)}"`);
    expect(response.statusCode).toBe(413);
    expect(response.json()).toStrictEqual({ error: "payload_too_large" });
  });

  it("otro tipo de contenido da 415", async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const response = await app.inject({
      method: "POST",
      url: `${tenant.base}/projects/${projectId}/analyses`,
      headers: { ...auth(tenant), "content-type": "text/plain" },
      payload: example,
    });
    expect(response.statusCode).toBe(415);
  });

  it("no sube a un proyecto de otro workspace", async () => {
    const a = await newTenant();
    const b = await newTenant();
    const foreign = await newProject(b);
    const response = await upload(a, foreign, example);
    expect(response.statusCode).toBe(404);
  });

  it(`aplica la cuota de ${MAX_ANALYSES_PER_PROJECT} análisis (409 quota_exceeded)`, async () => {
    const tenant = await newTenant();
    const projectId = await newProject(tenant);
    const filler = Array.from({ length: MAX_ANALYSES_PER_PROJECT }, (_, i) => ({
      workspaceId: tenant.workspaceId,
      projectId,
      schemaVersion: "0.4.0",
      graph: {},
      sizeBytes: 2,
      sha256: i.toString(16).padStart(64, "0"),
    }));
    await database.asOwner((owner) => owner.insert(analysisRun).values(filler));
    const response = await upload(tenant, projectId, example);
    expect(response.json()).toStrictEqual({ error: "quota_exceeded" });
  });
});

describe("límite de peticiones", () => {
  it(`responde 429 después de ${WRITE_RATE_PER_MINUTE} escrituras por minuto`, async () => {
    const limited = buildApp({ logLevel: "silent", graphMaxBytes: GRAPH_MAX_BYTES }, database.db);
    const tenant = await newTenant();
    const send = () =>
      limited.inject({
        method: "POST",
        url: `${tenant.base}/projects`,
        headers: auth(tenant),
        payload: { name: "" },
      });
    const statuses = await Promise.all(Array.from({ length: WRITE_RATE_PER_MINUTE }, send));
    const last = await send();
    await limited.close();
    expect(new Set(statuses)).not.toContain(429);
    expect(last.statusCode).toBe(429);
    expect(last.json()).toStrictEqual({ error: "too_many_requests" });
  });
});
