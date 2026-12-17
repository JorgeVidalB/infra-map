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

describe("loadConfig", () => {
  it("usa valores por defecto seguros", () => {
    expect(loadConfig({})).toStrictEqual({ host: "127.0.0.1", port: 3000, logLevel: "info" });
  });

  it("lee HOST, PORT y LOG_LEVEL", () => {
    expect(loadConfig({ HOST: "0.0.0.0", PORT: "8080", LOG_LEVEL: "warn" })).toStrictEqual({
      host: "0.0.0.0",
      port: 8080,
      logLevel: "warn",
    });
  });

  it.each(["0", "65536", "80a", "-1", "1e3", " 80", "123456"])("rechaza PORT=%j", (port) => {
    expect(configError(() => loadConfig({ PORT: port }))).toBe(
      "PORT debe ser un entero de 1 a 65535",
    );
  });

  it("rechaza un HOST con caracteres no válidos", () => {
    expect(configError(() => loadConfig({ HOST: "http://x/y" }))).toBe(
      "HOST no es un nombre de host válido",
    );
  });

  it("rechaza un LOG_LEVEL desconocido sin citarlo", () => {
    expect(configError(() => loadConfig({ LOG_LEVEL: "verbose-xyz" }))).not.toContain(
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
