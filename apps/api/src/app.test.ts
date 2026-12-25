import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { BODY_LIMIT_BYTES, buildApp } from "./app.ts";
import type { GithubConfig } from "./config.ts";
import { testDatabase, type TestDatabase } from "./test/db.ts";

const CONFIG = { logLevel: "silent", graphMaxBytes: 64 * 1024 } as const;

let database: TestDatabase;
const apps: ReturnType<typeof buildApp>[] = [];

function newApp(): ReturnType<typeof buildApp> {
  const app = buildApp(CONFIG, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
  });
  apps.push(app);
  return app;
}

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe("GET /health", () => {
  it("responde ok y nada más", async () => {
    const response = await newApp().inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: "ok" });
    expect(response.headers["content-type"]).toBe("application/json; charset=utf-8");
  });

  it("no revela el servidor", async () => {
    const response = await newApp().inject({ method: "GET", url: "/health" });
    expect(response.headers["x-powered-by"]).toBeUndefined();
    expect(response.headers["server"]).toBeUndefined();
  });

  it("rechaza otros métodos sin citar la ruta", async () => {
    const response = await newApp().inject({ method: "POST", url: "/health" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual({ error: "not_found" });
  });
});

describe("errores", () => {
  it("una ruta desconocida da 404 sin citarla", async () => {
    const response = await newApp().inject({ method: "GET", url: "/<script>alert(1)</script>" });
    expect(response.statusCode).toBe(404);
    expect(response.body).toBe('{"error":"not_found"}');
  });

  it("un JSON mal formado da 400 sin citar la entrada", async () => {
    const app = newApp();
    app.post("/eco", async () => ({ ok: true }));
    const response = await app.inject({
      method: "POST",
      url: "/eco",
      headers: { "content-type": "application/json" },
      payload: '{"secreto": "s3cr3t-value"',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('{"error":"bad_request"}');
  });

  it("un cuerpo por encima del límite da 413", async () => {
    const app = newApp();
    app.post("/eco", async () => ({ ok: true }));
    const response = await app.inject({
      method: "POST",
      url: "/eco",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ x: "a".repeat(BODY_LIMIT_BYTES) }),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toStrictEqual({ error: "payload_too_large" });
  });

  it("un error interno da 500 sin mensaje ni traza", async () => {
    const app = newApp();
    app.get("/falla", async () => {
      throw new Error("detalle interno s3cr3t-value");
    });
    const response = await app.inject({ method: "GET", url: "/falla" });
    expect(response.statusCode).toBe(500);
    expect(response.body).toBe('{"error":"internal_server_error"}');
  });
});

describe("GET /ready (ADR-035, E9)", () => {
  it("responde ok si la base contesta", async () => {
    const response = await newApp().inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toStrictEqual({ status: "ok" });
  });

  it("responde 503 sin detalles si la base falla", async () => {
    const broken = {
      execute: async () => {
        throw new Error("connect ECONNREFUSED postgresql://usuario:clave@db");
      },
    } as unknown as TestDatabase["db"];
    const app = buildApp(CONFIG, broken);
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.body).toBe('{"error":"service_unavailable"}');
  });

  it("responde 503 si la base no contesta a tiempo", async () => {
    const stuck = {
      execute: () => new Promise(() => undefined),
    } as unknown as TestDatabase["db"];
    const app = buildApp(CONFIG, stuck, { readyTimeoutMs: 20 });
    apps.push(app);
    const response = await app.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(503);
  });
});

function readyFrom(app: ReturnType<typeof buildApp>, forwardedFor: string) {
  return app.inject({
    method: "GET",
    url: "/ready",
    headers: { "x-forwarded-for": forwardedFor },
  });
}

describe("TRUST_PROXY_HOPS (ADR-035, E10)", () => {
  const ready = readyFrom;

  it("con un salto, el límite usa la IP que añade el proxy, no la que inventa el cliente", async () => {
    const app = buildApp(CONFIG, database.db, {
      rateLimit: { write: 1, read: 1 },
      trustProxyHops: 1,
    });
    apps.push(app);
    expect((await ready(app, "1.1.1.1, 203.0.113.7")).statusCode).toBe(200);
    // Mismo cliente real, otra IP inventada delante: sigue contando como el mismo.
    expect((await ready(app, "9.9.9.9, 203.0.113.7")).statusCode).toBe(429);
    // Otro cliente real.
    expect((await ready(app, "1.1.1.1, 203.0.113.8")).statusCode).toBe(200);
  });

  it("sin saltos, X-Forwarded-For no cuenta", async () => {
    const app = buildApp(CONFIG, database.db, { rateLimit: { write: 1, read: 1 } });
    apps.push(app);
    expect((await ready(app, "203.0.113.7")).statusCode).toBe(200);
    expect((await ready(app, "203.0.113.8")).statusCode).toBe(429);
  });
});

function sessionFrom(app: ReturnType<typeof buildApp>, headers: Record<string, string>) {
  return app.inject({ method: "GET", url: "/v1/auth/session", headers });
}

describe("la entrada por el Worker (ADR-058, P2)", () => {
  const [key, next] = ["k".repeat(43), "n".repeat(43)];
  function gated(read = 100) {
    const app = buildApp(CONFIG, database.db, {
      login: { webOrigin: "https://web.example.com" },
      gatewayKeys: [key, next],
      rateLimit: { write: read, read },
    });
    apps.push(app);
    return app;
  }

  it("sin una clave válida, todo es 404 menos las sondas", async () => {
    const app = gated();
    expect((await sessionFrom(app, {})).statusCode).toBe(404);
    expect((await sessionFrom(app, { "x-infra-map-gateway": "otra" })).statusCode).toBe(404);
    expect((await app.inject("/health")).statusCode).toBe(200);
    expect((await app.inject("/ready")).statusCode).toBe(200);
  });

  it("los contenedores de análisis llegan sin ella, con lo suyo", async () => {
    const github: GithubConfig = { clientId: "id", clientSecret: "secreto", slug: "app" };
    const app = buildApp(CONFIG, database.db, {
      login: { webOrigin: "https://web.example.com" },
      github,
      gatewayKeys: [key],
      jobs: {
        opener: { open: async () => ({ ok: false, problem: "github" }), discard: async () => {} },
        launcher: { run: async () => "launched" },
        verifyIdentity: async () => false,
      },
    });
    apps.push(app);
    const url = `/v1/jobs/${crypto.randomUUID()}/key`;
    expect((await app.inject({ method: "POST", url })).statusCode).toBe(401);
  });

  it("valen las dos claves, para poder cambiarla", async () => {
    const app = gated();
    const open = buildApp(CONFIG, database.db, { login: { webOrigin: "https://web.example.com" } });
    apps.push(open);
    const direct = await sessionFrom(open, {});
    expect(direct.statusCode).not.toBe(404);
    expect((await sessionFrom(app, { "x-infra-map-gateway": key })).statusCode).toBe(
      direct.statusCode,
    );
    expect((await sessionFrom(app, { "x-infra-map-gateway": next })).statusCode).toBe(
      direct.statusCode,
    );
  });

  it("el límite cuenta por la IP que dice el Worker", async () => {
    const app = gated(1);
    const from = async (ip: string) =>
      (await sessionFrom(app, { "x-infra-map-gateway": key, "x-infra-map-client-ip": ip }))
        .statusCode;
    const first = await from("203.0.113.7");
    expect(first).not.toBe(429);
    expect(await from("203.0.113.7")).toBe(429);
    expect(await from("203.0.113.8")).toBe(first);
  });

  it("en una ruta directa, esa IP no se cree", async () => {
    const app = gated(1);
    const ready = async (ip: string) =>
      (await app.inject({ url: "/ready", headers: { "x-infra-map-client-ip": ip } })).statusCode;
    expect(await ready("203.0.113.7")).toBe(200);
    expect(await ready("203.0.113.8")).toBe(429);
  });
});
