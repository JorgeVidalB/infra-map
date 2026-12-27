import { describe, expect, it } from "vitest";
import * as parse from "./parse.ts";

const ID = "11111111-2222-4333-8444-555555555555";
const SECRET = "s".repeat(43);

describe("respuestas de la API (ADR-009)", () => {
  it("la cuenta, con sus workspaces", () => {
    const data = {
      user: { id: ID, email: "ana@example.com", name: null },
      workspaces: [{ id: ID, name: "Equipo", role: "owner" }],
    };
    expect(parse.parseAccount(data)).toStrictEqual({
      user: { id: ID, email: "ana@example.com", name: undefined, canCreateWorkspaces: false },
      workspaces: [{ id: ID, name: "Equipo", role: "owner" }],
    });
    const admin = [{ id: ID, name: "Equipo", role: "admin" }];
    expect(parse.parseAccount({ ...data, workspaces: admin })).toBeUndefined();
    expect(parse.parseAccount({ ...data, user: { id: "x" } })).toBeUndefined();
  });

  it("una lista con un elemento malo se rechaza entera", () => {
    const good = { id: ID, name: "Tienda" };
    expect(parse.parseProjects({ items: [good] })).toStrictEqual([good]);
    for (const bad of [{ id: "x", name: "a" }, { id: ID, name: "a\u0000" }, { id: ID }, null]) {
      expect(parse.parseProjects({ items: [good, bad] })).toBeUndefined();
    }
    expect(parse.parseProjects({ items: "x" })).toBeUndefined();
    expect(parse.parseProjects(undefined)).toBeUndefined();
  });

  it("las fechas tienen que ser fechas", () => {
    const item = { id: ID, name: "ci", scopes: ["read"], expiresAt: "2027-01-01T00:00:00Z" };
    expect(parse.parseTokens({ items: [item] })?.[0]?.canWrite).toBe(false);
    expect(parse.parseTokens({ items: [{ ...item, expiresAt: "pronto" }] })).toBeUndefined();
  });

  it("el enlace de invitación solo vale si es de esta web", () => {
    const url = `${location.origin}/invitacion#${SECRET}`;
    expect(parse.parseInvitationUrl({ url })).toBe(url);
    for (const bad of [
      `https://evil.example/invitacion#${SECRET}`,
      `${location.origin}/invitacion#x`,
      "javascript:alert(1)",
    ]) {
      expect(parse.parseInvitationUrl({ url: bad })).toBeUndefined();
    }
  });

  it("códigos y tokens con su formato exacto", () => {
    expect(parse.parseRecoveryCodes({ recoveryCodes: ["ABCD-0123-WXYZ-7777"] })).toHaveLength(1);
    expect(parse.parseRecoveryCodes({ recoveryCodes: ["abcd"] })).toBeUndefined();
    expect(parse.parseRecoveryCodes({ recoveryCodes: [] })).toBeUndefined();
    expect(parse.parseNewToken({ token: `im_${SECRET}` })).toBe(`im_${SECRET}`);
    expect(parse.parseNewToken({ token: "<b>" })).toBeUndefined();
  });
});
