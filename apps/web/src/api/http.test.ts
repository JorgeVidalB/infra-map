import { DEFAULT_MAX_BYTES } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiJson, apiText, fetchGraph, GRAPH_MAX_BYTES } from "./http.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const JSON_TYPE = { "content-type": "application/json; charset=utf-8" };

function stub(respond: () => Response | Promise<Response>) {
  const mock = vi.fn<typeof fetch>(async () => respond());
  vi.stubGlobal("fetch", mock);
  return mock;
}

function reply(status: number, body: string, headers: Record<string, string> = JSON_TYPE) {
  return () => new Response(body, { status, headers });
}

function parseOne(data: unknown) {
  return data === 1 ? "uno" : undefined;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("peticiones a la API (ADR-053, L8)", () => {
  it("el límite del grafo es el del contrato", () => {
    expect(GRAPH_MAX_BYTES).toBe(DEFAULT_MAX_BYTES);
  });

  it("van al mismo origen, sin redirecciones ni caché, y con JSON", async () => {
    const mock = stub(reply(200, "{}"));
    await apiText("/auth/recovery", { method: "POST", body: { code: "x" } });
    expect(mock.mock.calls[0]?.[0]).toBe("/api/v1/auth/recovery");
    expect(mock.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      body: '{"code":"x"}',
    });
  });

  it("un 204 es una respuesta vacía", async () => {
    stub(() => new Response(null, { status: 204 }));
    expect(await apiText("/x")).toStrictEqual({ ok: true, value: "" });
  });

  it.each([
    [401, "{}", "unauthorized"],
    [403, "{}", "forbidden"],
    [403, '{"error":"recent_login_required"}', "recent_login_required"],
    [404, "{}", "not_found"],
    [409, '{"error":"last_owner"}', "last_owner"],
    [409, '{"error":"<b>otro</b>"}', "bad_response"],
    [429, "no es json", "rate_limited"],
    [500, '{"error":"internal_server_error"}', "server"],
  ])("%i con %s da %s", async (status, body, error) => {
    stub(reply(status, body));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error });
  });

  it("sin API detrás, la página de la web no se toma por una respuesta", async () => {
    stub(reply(200, "<!doctype html>", { "content-type": "text/html" }));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error: "unavailable" });
    stub(reply(405, "", {}));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error: "unavailable" });
    stub(reply(502, "", { "content-type": "text/html" }));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error: "server" });
  });

  it("corta una respuesta demasiado grande, lo diga o no la cabecera", async () => {
    stub(reply(200, '"0123456789"'));
    expect(await apiText("/x", { maxBytes: 5 })).toStrictEqual({ ok: false, error: "too_large" });
    stub(reply(200, "{}", { ...JSON_TYPE, "content-length": "99" }));
    expect(await apiText("/x", { maxBytes: 5 })).toStrictEqual({ ok: false, error: "too_large" });
  });

  it("distingue el plazo agotado de un fallo de red", async () => {
    stub(() => Promise.reject(new DOMException("x", "TimeoutError")));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error: "timeout" });
    stub(() => Promise.reject(new TypeError("x")));
    expect(await apiText("/x")).toStrictEqual({ ok: false, error: "network" });
  });

  it("un JSON roto o con otra forma no pasa", async () => {
    stub(reply(200, "1"));
    expect(await apiJson("/x", parseOne)).toStrictEqual({ ok: true, value: "uno" });
    stub(reply(200, "{"));
    expect(await apiJson("/x", parseOne)).toStrictEqual({ ok: false, error: "bad_response" });
  });

  it("solo pide grafos con ids válidos", async () => {
    const mock = stub(reply(200, "{}"));
    expect(await fetchGraph("../x", PROJECT)).toStrictEqual({ ok: false, error: "not_found" });
    expect(mock).not.toHaveBeenCalled();
    expect(await fetchGraph(WS, PROJECT)).toStrictEqual({
      ok: true,
      value: { text: "{}", analysisId: undefined },
    });
    expect(mock.mock.calls[0]?.[0]).toBe(`/api/v1/workspaces/${WS}/projects/${PROJECT}/graph`);
  });
});
