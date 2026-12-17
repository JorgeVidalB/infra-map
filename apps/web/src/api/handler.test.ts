import { describe, expect, it, vi } from "vitest";
import { parseGraphPortResponse, requestGraph } from "../worker/api-source.ts";
import { handleApiRequest, parseApiRequest, parseGraphPortRequest, servePort } from "./handler.ts";
import { createApiSession } from "./session.ts";
import { inThreadApiClient } from "./test-api.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const TOKEN = `im_${"t".repeat(43)}`;
const GRAPH = '{"schemaVersion":"0.4.0"}';

function graphSession() {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(GRAPH, { status: 200 }));
  const session = createApiSession({ origin: "https://api.example.com", fetch: fetchMock });
  session.setToken(TOKEN);
  return { session, fetchMock };
}

describe("parseApiRequest (ADR-034, D7)", () => {
  it.each([
    [{ id: 1, type: "auth", token: TOKEN }, true],
    [{ id: 1, type: "auth", token: "x".repeat(65) }, false],
    [{ id: 1, type: "signOut" }, true],
    [{ id: 1, type: "projects", workspaceId: WS }, true],
    [{ id: 1, type: "projects", workspaceId: "../x" }, false],
    [{ id: 1, type: "connect", port: {} }, false],
    [{ id: "1", type: "signOut" }, false],
    [{ id: 1, type: "token" }, false],
    [null, false],
  ])("%o → %s", (data, valid) => {
    expect(parseApiRequest(data) !== undefined).toBe(valid);
  });

  it("acepta un puerto de verdad", () => {
    const { port1 } = new MessageChannel();
    expect(parseApiRequest({ id: 1, type: "connect", port: port1 })?.type).toBe("connect");
    port1.close();
  });
});

describe("handleApiRequest", () => {
  it("nunca devuelve el token", async () => {
    const { session } = graphSession();
    const response = await handleApiRequest(session, { id: 7, type: "auth", token: TOKEN });
    expect(response).toStrictEqual({ id: 7, type: "auth", ok: true });
    expect(JSON.stringify(response)).not.toContain(TOKEN);
  });
});

describe("grafo por MessagePort (worker de la API → worker del grafo)", () => {
  it("el texto llega por el puerto", async () => {
    const { session, fetchMock } = graphSession();
    const { port1, port2 } = new MessageChannel();
    servePort(session, port1);
    expect(await requestGraph(port2, WS, PROJECT)).toStrictEqual({ ok: true, value: GRAPH });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/projects/${PROJECT}/graph`);
  });

  it("los errores llegan como código", async () => {
    const session = createApiSession({
      origin: "https://api.example.com",
      fetch: vi.fn<typeof fetch>(),
    });
    const { port1, port2 } = new MessageChannel();
    servePort(session, port1);
    expect(await requestGraph(port2, WS, PROJECT)).toStrictEqual({
      ok: false,
      error: "no_token",
    });
  });

  it("si nadie responde, se agota el plazo", async () => {
    const { port2 } = new MessageChannel();
    expect(await requestGraph(port2, WS, PROJECT, 20)).toStrictEqual({
      ok: false,
      error: "timeout",
    });
  });

  it("valida la forma de las peticiones y las respuestas del puerto", () => {
    expect(parseGraphPortRequest({ workspaceId: WS, projectId: "x" })).toBeUndefined();
    expect(parseGraphPortResponse({ ok: true, value: 1 })).toBeUndefined();
    expect(parseGraphPortResponse({ ok: false, error: "otro" })).toBeUndefined();
    expect(parseGraphPortResponse({ ok: false, error: "forbidden" })).toStrictEqual({
      ok: false,
      error: "forbidden",
    });
  });
});

describe("createApiClient", () => {
  it("sabe si hay sesión sin guardar el token, y la pierde con un 401", async () => {
    const client = inThreadApiClient(async () => new Response("", { status: 401 }));
    expect(client.isConnected()).toBe(false);
    expect(await client.setToken("no-es-un-token")).toBe(false);
    expect(await client.setToken(TOKEN)).toBe(true);
    expect(client.isConnected()).toBe(true);
    expect(await client.projects(WS)).toStrictEqual({ ok: false, error: "unauthorized" });
    expect(client.isConnected()).toBe(false);
    expect(client.wasRejected()).toBe(true);
  });

  it("olvidar el token desconecta", async () => {
    const client = inThreadApiClient(vi.fn<typeof fetch>());
    await client.setToken(TOKEN);
    await client.signOut();
    expect(client.isConnected()).toBe(false);
    expect(await client.projects(WS)).toStrictEqual({ ok: false, error: "no_token" });
  });
});
