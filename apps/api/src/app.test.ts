import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { BODY_LIMIT_BYTES, buildApp } from "./app.ts";
import { testDatabase, type TestDatabase } from "./test/db.ts";

const CONFIG = { logLevel: "silent", graphMaxBytes: 64 * 1024 } as const;

let database: TestDatabase;
const apps: ReturnType<typeof buildApp>[] = [];

function newApp(): ReturnType<typeof buildApp> {
  const app = buildApp(CONFIG, database.db, { rateLimit: { write: 100_000, read: 100_000 } });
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
