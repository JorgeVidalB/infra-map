import { describe, expect, it } from "vitest";
import { PushConfigError, resolvePushTarget, type PushTargetInput } from "./target.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const TOKEN = `im_${"a".repeat(43)}`;
const VALID: PushTargetInput = {
  api: "https://api.example.com",
  workspace: WS,
  project: PROJECT,
  token: TOKEN,
};

function configError(input: PushTargetInput): string {
  try {
    resolvePushTarget(input);
  } catch (error) {
    if (error instanceof PushConfigError) return error.message;
    throw error;
  }
  throw new Error("se esperaba un PushConfigError");
}

describe("resolvePushTarget", () => {
  it("construye la URL de subida con los ids validados", () => {
    const target = resolvePushTarget(VALID);
    expect(target.url.href).toBe(
      `https://api.example.com/v1/workspaces/${WS}/projects/${PROJECT}/analyses`,
    );
    expect(target.timeoutMs).toBe(30_000);
  });

  it("respeta un prefijo de ruta y quita la barra final", () => {
    const target = resolvePushTarget({ ...VALID, api: "https://example.com/infra-map/" });
    expect(target.url.pathname).toBe(`/infra-map/v1/workspaces/${WS}/projects/${PROJECT}/analyses`);
  });

  it("pasa los ids a minúsculas", () => {
    const target = resolvePushTarget({ ...VALID, workspace: WS.toUpperCase() });
    expect(target.url.pathname).toContain(WS);
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"])(
    "admite http en %s",
    (api) => {
      expect(resolvePushTarget({ ...VALID, api }).url.protocol).toBe("http:");
    },
  );

  it.each([
    ["http://api.example.com", "https"],
    ["http://localhost.evil.com", "https"],
    ["ftp://api.example.com", "https"],
    ["https://usuario:clave@api.example.com", "usuario"],
    ["https://api.example.com?x=1", "query"],
    ["https://api.example.com#x", "query"],
    ["no es una url", "URL válida"],
    [undefined, "falta la URL"],
  ])("rechaza --api %s", (api, message) => {
    expect(configError({ ...VALID, api })).toContain(message);
  });

  it.each([
    [{ workspace: undefined }, "falta --workspace"],
    [{ workspace: "../../admin" }, "UUID"],
    [{ project: "x" }, "UUID"],
    [{ timeoutSeconds: 0 }, "--timeout"],
    [{ timeoutSeconds: 601 }, "--timeout"],
  ])("rechaza %o", (patch, message) => {
    expect(configError({ ...VALID, ...patch })).toContain(message);
  });

  it("exige el token y no lo cita si es inválido", () => {
    expect(configError({ ...VALID, token: undefined })).toContain("INFRA_MAP_TOKEN");
    const secret = "im_secreto-que-no-debe-aparecer";
    const message = configError({ ...VALID, token: secret });
    expect(message).not.toContain(secret);
    expect(message).toContain("formato");
  });
});
