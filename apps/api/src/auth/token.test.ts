import { describe, expect, it } from "vitest";

import { parseDays, parseScopes } from "../domain/tokens.ts";
import { bearerToken, generateToken, hashToken, TOKEN_PATTERN } from "./token.ts";

describe("tokens", () => {
  it("genera tokens im_ de 43 caracteres y guarda solo su SHA-256", () => {
    const { token, hash } = generateToken();
    expect(token).toMatch(TOKEN_PATTERN);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashToken(token));
    expect(generateToken().token).not.toBe(token);
  });

  it("solo acepta `Bearer im_…` exacto", () => {
    const { token } = generateToken();
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer ${token}`)).toBeUndefined();
    expect(bearerToken(`Bearer  ${token}`)).toBeUndefined();
    expect(bearerToken(token)).toBeUndefined();
    expect(bearerToken(undefined)).toBeUndefined();
    expect(bearerToken(`Bearer ${token}${"x".repeat(1000)}`)).toBeUndefined();
  });

  it("valida permisos y caducidad", () => {
    expect(parseScopes("read")).toStrictEqual(["read"]);
    expect(parseScopes("read,write,read")).toStrictEqual(["read", "write"]);
    expect(() => parseScopes("read,admin")).toThrow("los permisos");
    expect(parseDays(undefined)).toBe(90);
    expect(() => parseDays("366")).toThrow("la caducidad");
    expect(() => parseDays("0")).toThrow("la caducidad");
  });
});
