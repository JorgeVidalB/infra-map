import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { BODY_LIMIT_BYTES, buildApp } from "./app.ts";
import { testDatabase, type TestDatabase } from "./test/db.ts";

const CONFIG = { logLevel: "silent", graphMaxBytes: 64 * 1024 } as const;

let database: TestDatabase;
const apps: ReturnType<typeof buildApp>[] = [];

function newApp(corsOrigins: readonly string[] = []): ReturnType<typeof buildApp> {
  const app = buildApp(CONFIG, database.db, {
    rateLimit: { write: 100_000, read: 100_000 },
    corsOrigins,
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

describe("CORS (ADR-034, D4)", () => {
  const WEB = "https://infra-map.example.com";
  const GRAPH_URL = "/v1/workspaces/11111111-2222-4333-8444-555555555555/projects";

  function preflight(origin: string, method = "GET") {
    return newApp([WEB]).inject({
      method: "OPTIONS",
      url: GRAPH_URL,
      headers: {
        origin,
        "access-control-request-method": method,
        "access-control-request-headers": "authorization,if-none-match",
      },
    });
  }

  it("responde el preflight de un origen permitido solo con GET", async () => {
    const response = await preflight(WEB);
    expect(response.statusCode).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(WEB);
    expect(response.headers["access-control-allow-methods"]).toBe("GET");
    expect(response.headers["access-control-allow-headers"]).toBe("Authorization, If-None-Match");
    expect(response.headers["access-control-max-age"]).toBe("600");
    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("no da cabeceras CORS a otro origen", async () => {
    const response = await preflight("https://otra-web.example.com");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("expone el ETag y deja leer un 401 al origen permitido", async () => {
    const response = await newApp([WEB]).inject({
      method: "GET",
      url: GRAPH_URL,
      headers: { origin: WEB },
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers["access-control-allow-origin"]).toBe(WEB);
    expect(response.headers["access-control-expose-headers"]).toBe("ETag");
  });

  it("sin orígenes configurados no hay CORS", async () => {
    const response = await newApp().inject({
      method: "GET",
      url: GRAPH_URL,
      headers: { origin: WEB },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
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
