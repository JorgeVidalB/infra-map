import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../../test/fixtures.ts";
import { isExternalHost, normalizeTarget } from "./urls.ts";

describe("normalizeTarget (ADR-028, L6)", () => {
  it("URLs con host: esquema y host en minúsculas, puerto y ruta", () => {
    expect(normalizeTarget("HTTPS://API.Stripe.com/v1/charges")).toEqual({
      kind: "url",
      scheme: "https",
      host: "api.stripe.com",
      text: "https://api.stripe.com/v1/charges",
    });
    expect(normalizeTarget("http://backend:8000")).toEqual({
      kind: "url",
      scheme: "http",
      host: "backend",
      text: "http://backend:8000",
    });
    expect(normalizeTarget("wss://rt.example.io/ws")).toMatchObject({ scheme: "wss" });
  });

  it("quita credenciales, query string y fragmento", () => {
    expect(normalizeTarget("https://user:pass@api.acme.io/v1?key=abc#x")).toMatchObject({
      text: "https://api.acme.io/v1",
    });
    expect(normalizeTarget("/users?token=abc")).toEqual({ kind: "path", path: "/users" });
  });

  it("rutas: relativas, con base calculada y con partes calculadas", () => {
    expect(normalizeTarget("/users/{}")).toEqual({ kind: "path", path: "/users/{}" });
    expect(normalizeTarget("{}/items")).toEqual({ kind: "path", path: "/items" });
    expect(normalizeTarget("http://{}/api")).toEqual({ kind: "path", path: "/api" });
    expect(normalizeTarget("http://{}:8000")).toBeUndefined();
    expect(normalizeTarget("{}")).toBeUndefined();
  });

  it("descarta lo que no tiene un formato estricto", () => {
    const rejected = [
      "",
      "users",
      "ftp://files.acme.io/x",
      "javascript:alert(1)",
      "//cdn.acme.io/x",
      "https://[::1]/x",
      "https://bad_host.io/x",
      "https://acme.io:99999999/x",
      "https://acme.io/a b",
      "https://acme.io/<script>",
      "/a\\nb",
      `/${"a".repeat(300)}`,
      "x".repeat(3000),
    ];
    for (const raw of rejected) expect(normalizeTarget(raw)).toBeUndefined();
  });

  it("descarta secretos y series aleatorias en cualquier parte", () => {
    expect(normalizeTarget(`https://api.acme.io/${FAKE_SECRET}`)).toBeUndefined();
    expect(normalizeTarget(`/hooks/${FAKE_SECRET}`)).toBeUndefined();
    expect(normalizeTarget("/files/a1b2c3d4e5f6a7b8c9d0e1f2a3b4")).toBeUndefined();
    // En la query string o en las credenciales ni siquiera se miran: se quitan.
    expect(normalizeTarget(`https://x:${FAKE_SECRET}@api.acme.io/v1`)).toMatchObject({
      text: "https://api.acme.io/v1",
    });
  });
});

describe("isExternalHost", () => {
  it("solo dominios reales: sin IP, nombres sueltos ni reservados", () => {
    expect(isExternalHost("api.stripe.com")).toBe(true);
    expect(isExternalHost("hooks.slack.com")).toBe(true);
    for (const host of [
      "backend",
      "localhost",
      "app.localhost",
      "127.0.0.1",
      "10.0.0.5",
      "example.com",
      "api.example.org",
      "svc.test",
      "db.internal",
      "printer.local",
      "x.invalid",
    ]) {
      expect(isExternalHost(host)).toBe(false);
    }
  });
});
