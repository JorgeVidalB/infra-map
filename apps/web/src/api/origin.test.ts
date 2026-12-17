import headers from "../../public/_headers?raw";
import { describe, expect, it } from "vitest";
import { isApiOrigin, parseApiOrigin, withApiOrigin } from "./origin.ts";

const CSP = /Content-Security-Policy:\s*(.+)/.exec(headers)?.[1];

describe("isApiOrigin (ADR-034, D3)", () => {
  it.each([
    "https://api.infra-map.example.com",
    "https://api.example.com:8443",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("acepta %s", (value) => {
    expect(isApiOrigin(value)).toBe(true);
  });

  it.each([
    "",
    "api.example.com",
    "http://api.example.com",
    "https://api.example.com/",
    "https://api.example.com/v1",
    "https://api.example.com?x=1",
    "https://user:pass@api.example.com",
    "https://*.example.com",
    "https://API.example.com",
    "https://api.example.com; script-src *",
    "https://api.example.com 'unsafe-inline'",
    "javascript:alert(1)",
    "data:text/plain,x",
  ])("rechaza %s", (value) => {
    expect(isApiOrigin(value)).toBe(false);
  });
});

describe("parseApiOrigin", () => {
  it("sin valor no hay API", () => {
    expect(parseApiOrigin(undefined)).toBeUndefined();
    expect(parseApiOrigin("")).toBeUndefined();
  });

  it("un valor inválido hace fallar el build", () => {
    expect(() => parseApiOrigin("https://x.example.com/ruta")).toThrow("VITE_API_ORIGIN");
  });
});

describe("withApiOrigin", () => {
  it("solo añade el origen a connect-src de la CSP real", () => {
    expect(CSP).toBeDefined();
    const csp = CSP ?? "";
    const next = withApiOrigin(csp, "https://api.example.com");
    expect(next).toContain("connect-src 'self' https://api.example.com;");
    expect(next.replace(" https://api.example.com", "")).toBe(csp.trim());
  });

  it("sin origen deja la CSP igual", () => {
    expect(withApiOrigin("default-src 'self'", undefined)).toBe("default-src 'self'");
  });

  it("no acepta un origen inválido ni una CSP sin connect-src", () => {
    expect(() => withApiOrigin("connect-src 'self'", "https://x.example.com; a")).toThrow(
      "origen de la API no válido",
    );
    expect(() => withApiOrigin("default-src 'self'", "https://x.example.com")).toThrow(
      "la CSP no tiene connect-src",
    );
  });
});
