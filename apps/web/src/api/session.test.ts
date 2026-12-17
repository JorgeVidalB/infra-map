import { DEFAULT_MAX_BYTES } from "@infra-map/graph-schema";
import { describe, expect, it, vi } from "vitest";
import { createApiSession, GRAPH_MAX_BYTES, parseProjects, PROJECTS_MAX_BYTES } from "./session.ts";

const ORIGIN = "https://api.example.com";
const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ANALYSIS = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const TOKEN = `im_${"t".repeat(43)}`;
const GRAPH = '{"schemaVersion":"0.4.0"}';

type FetchArgs = Parameters<typeof fetch>;

function reply(status: number, body = "", headers: Record<string, string> = {}): Response {
  return new Response(status === 304 ? null : body, { status, headers });
}

function session(handler: (...args: FetchArgs) => Promise<Response>, timeoutMs?: number) {
  const fetchMock = vi.fn<typeof fetch>(handler);
  const api = createApiSession({ origin: ORIGIN, fetch: fetchMock, timeoutMs });
  api.setToken(TOKEN);
  return { api, fetchMock };
}

function requestOf(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>, call = 0) {
  const [url, init] = fetchMock.mock.calls[call] ?? [];
  return { url: String(url), init: init ?? {}, headers: new Headers(init?.headers) };
}

describe("createApiSession (ADR-034)", () => {
  it("el límite del grafo es el del contrato", () => {
    expect(GRAPH_MAX_BYTES).toBe(DEFAULT_MAX_BYTES);
  });

  it("solo acepta tokens con el formato de Infra Map y sin token no llama a la API", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const api = createApiSession({ origin: ORIGIN, fetch: fetchMock });
    expect(api.setToken("Bearer x")).toBe(false);
    expect(await api.listProjects(WS)).toStrictEqual({ ok: false, error: "no_token" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pide la lista con el token, sin cookies, sin redirecciones y sin caché", async () => {
    const { api, fetchMock } = session(async () =>
      reply(200, JSON.stringify({ items: [{ id: PROJECT, name: "Nova", createdAt: "x" }] })),
    );
    expect(await api.listProjects(WS)).toStrictEqual({
      ok: true,
      value: [{ id: PROJECT, name: "Nova" }],
    });
    const { url, init, headers } = requestOf(fetchMock);
    expect(url).toBe(`${ORIGIN}/v1/workspaces/${WS}/projects`);
    expect(headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(init).toMatchObject({
      method: "GET",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      mode: "cors",
    });
  });

  it("un id que no es UUID no llega a la API", async () => {
    const { api, fetchMock } = session(async () => reply(200));
    expect(await api.fetchGraph(WS, "../../admin")).toStrictEqual({
      ok: false,
      error: "not_found",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [429, "rate_limited"],
    [500, "server"],
    [418, "bad_response"],
  ] as const)("un %i es %s y no cita la respuesta", async (status, error) => {
    const { api } = session(async () => reply(status, '{"error":"<b>texto</b>"}'));
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: false, error });
  });

  it("un 401 borra el token", async () => {
    const { api, fetchMock } = session(async () => reply(401));
    await api.listProjects(WS);
    expect(await api.listProjects(WS)).toStrictEqual({ ok: false, error: "no_token" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("un fallo de red o una redirección es network", async () => {
    const { api } = session(async () => {
      throw new TypeError("fetch failed: redirect a https://otro.example.com");
    });
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: false, error: "network" });
  });

  it("corta cuando se agota el plazo", async () => {
    const { api } = session(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
      20,
    );
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: false, error: "timeout" });
  });

  it("no descarga más del límite (por content-length o por el cuerpo)", async () => {
    const big = "x".repeat(PROJECTS_MAX_BYTES + 1);
    const declared = session(async () =>
      reply(200, "{}", { "content-length": String(GRAPH_MAX_BYTES + 1) }),
    );
    expect(await declared.api.fetchGraph(WS, PROJECT)).toStrictEqual({
      ok: false,
      error: "too_large",
    });
    const streamed = session(async () => reply(200, big));
    expect(await streamed.api.listProjects(WS)).toStrictEqual({ ok: false, error: "too_large" });
  });

  it("reutiliza el último grafo si la API responde 304 a su ETag", async () => {
    const etag = `"${ANALYSIS}"`;
    const { api, fetchMock } = session(async (_url, init) =>
      new Headers(init?.headers).get("if-none-match") === etag
        ? reply(304, "", { etag })
        : reply(200, GRAPH, { etag }),
    );
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: true, value: GRAPH });
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: true, value: GRAPH });
    expect(requestOf(fetchMock, 0).headers.get("if-none-match")).toBeNull();
    expect(requestOf(fetchMock, 1).headers.get("if-none-match")).toBe(etag);
  });

  it("cambiar de token borra la caché", async () => {
    const etag = `"${ANALYSIS}"`;
    const { api, fetchMock } = session(async () => reply(200, GRAPH, { etag }));
    await api.fetchGraph(WS, PROJECT);
    api.setToken(`im_${"u".repeat(43)}`);
    await api.fetchGraph(WS, PROJECT);
    expect(requestOf(fetchMock, 1).headers.get("if-none-match")).toBeNull();
  });

  it("un 304 sin grafo guardado es una respuesta inesperada", async () => {
    const { api } = session(async () => reply(304));
    expect(await api.fetchGraph(WS, PROJECT)).toStrictEqual({ ok: false, error: "bad_response" });
  });
});

describe("parseProjects", () => {
  it.each([
    ["no es JSON", "<html>"],
    ["sin items", "{}"],
    ["id que no es UUID", JSON.stringify({ items: [{ id: "x", name: "a" }] })],
    ["nombre vacío", JSON.stringify({ items: [{ id: PROJECT, name: "" }] })],
    ["nombre largo", JSON.stringify({ items: [{ id: PROJECT, name: "a".repeat(101) }] })],
    ["caracteres de control", JSON.stringify({ items: [{ id: PROJECT, name: "a\u0007b" }] })],
    ["demasiados", JSON.stringify({ items: Array.from({ length: 201 }, () => ({})) })],
  ])("rechaza una lista con %s", (_case, text) => {
    expect(parseProjects(text)).toBeUndefined();
  });

  it("se queda solo con id y nombre", () => {
    const text = JSON.stringify({ items: [{ id: PROJECT, name: "<b>Nova</b>", extra: 1 }] });
    expect(parseProjects(text)).toStrictEqual([{ id: PROJECT, name: "<b>Nova</b>" }]);
  });
});
