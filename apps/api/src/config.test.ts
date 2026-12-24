import { describe, expect, it } from "vitest";

import { ConfigError, loadConfig, loadDatabaseUrl } from "./config.ts";

const SECRET_URL = "postgresql://user:s3cr3t-value@db.example.com/app";

function configError(load: () => unknown): string {
  try {
    load();
  } catch (error) {
    return error instanceof ConfigError ? error.message : "otro error";
  }
  return "sin error";
}

const DB = { DATABASE_URL: SECRET_URL };

describe("loadConfig", () => {
  it("usa valores por defecto seguros", () => {
    expect(loadConfig(DB)).toStrictEqual({
      host: "127.0.0.1",
      port: 3000,
      logLevel: "info",
      databaseUrl: SECRET_URL,
      graphMaxBytes: 5 * 1024 * 1024,
      corsOrigins: [],
      trustProxyHops: 0,
      login: undefined,
    });
  });

  it("el login exige sus tres variables y nunca cita sus valores", () => {
    const login = {
      WEB_ORIGIN: "http://localhost:5173",
      WORKOS_CLIENT_ID: "client_prueba",
      WORKOS_API_KEY: "sk_prueba",
    };
    expect(loadConfig({ ...DB, ...login }).login).toStrictEqual({
      webOrigin: "http://localhost:5173",
      workosClientId: "client_prueba",
      workosApiKey: "sk_prueba",
    });
    for (const name of Object.keys(login)) {
      for (const value of ["", "valor-malo/"]) {
        const message = configError(() => loadConfig({ ...DB, ...login, [name]: value }));
        expect(message).toContain(name);
        expect(message).not.toContain("valor-malo");
      }
    }
  });

  it("lee TRUST_PROXY_HOPS de 0 a 3", () => {
    expect(loadConfig({ ...DB, TRUST_PROXY_HOPS: "1" }).trustProxyHops).toBe(1);
    for (const value of ["4", "-1", "1.5", "true", "01"]) {
      expect(configError(() => loadConfig({ ...DB, TRUST_PROXY_HOPS: value }))).toContain(
        "TRUST_PROXY_HOPS",
      );
    }
  });

  it("lee CORS_ORIGINS como orígenes exactos sin repetir", () => {
    const env = {
      ...DB,
      CORS_ORIGINS:
        "https://infra-map.example.com, http://localhost:4173,https://infra-map.example.com",
    };
    expect(loadConfig(env).corsOrigins).toStrictEqual([
      "https://infra-map.example.com",
      "http://localhost:4173",
    ]);
  });

  it.each([
    "*",
    "https://*.example.com",
    "https://example.com/",
    "https://example.com/ruta",
    "http://example.com",
    "ftp://example.com",
    "https://usuario:clave@example.com",
    "null",
    Array.from({ length: 11 }, (_, i) => `https://w${i}.example.com`).join(","),
  ])("rechaza CORS_ORIGINS=%s sin citarlo", (value) => {
    const message = configError(() => loadConfig({ ...DB, CORS_ORIGINS: value }));
    expect(message).toContain("CORS_ORIGINS");
    expect(message).not.toContain(value);
  });

  it("lee HOST, PORT, LOG_LEVEL y GRAPH_MAX_BYTES", () => {
    const env = {
      ...DB,
      HOST: "0.0.0.0",
      PORT: "8080",
      LOG_LEVEL: "warn",
      GRAPH_MAX_BYTES: "2048",
    };
    expect(loadConfig(env)).toMatchObject({
      host: "0.0.0.0",
      port: 8080,
      logLevel: "warn",
      graphMaxBytes: 2048,
    });
  });

  it("exige DATABASE_URL", () => {
    expect(configError(() => loadConfig({}))).toBe("falta DATABASE_URL");
  });

  it.each(["100", "52428801", "5MB", "-1"])("rechaza GRAPH_MAX_BYTES=%j", (value) => {
    expect(configError(() => loadConfig({ ...DB, GRAPH_MAX_BYTES: value }))).toMatch(
      /^GRAPH_MAX_BYTES/,
    );
  });

  it.each(["0", "65536", "80a", "-1", "1e3", " 80", "123456"])("rechaza PORT=%j", (port) => {
    expect(configError(() => loadConfig({ ...DB, PORT: port }))).toBe(
      "PORT debe ser un entero de 1 a 65535",
    );
  });

  it("rechaza un HOST con caracteres no válidos", () => {
    expect(configError(() => loadConfig({ ...DB, HOST: "http://x/y" }))).toBe(
      "HOST no es un nombre de host válido",
    );
  });

  it("rechaza un LOG_LEVEL desconocido sin citarlo", () => {
    expect(configError(() => loadConfig({ ...DB, LOG_LEVEL: "verbose-xyz" }))).not.toContain(
      "verbose-xyz",
    );
  });
});

describe("loadDatabaseUrl", () => {
  it("acepta postgres:// y postgresql://", () => {
    expect(loadDatabaseUrl({ DATABASE_URL: SECRET_URL })).toBe(SECRET_URL);
  });

  it("exige DATABASE_URL", () => {
    expect(configError(() => loadDatabaseUrl({}))).toBe("falta DATABASE_URL");
  });

  it("rechaza otro esquema sin citar el valor", () => {
    expect(
      configError(() => loadDatabaseUrl({ DATABASE_URL: "mysql://u:s3cr3t-value@h/db" })),
    ).not.toContain("s3cr3t");
  });
});
