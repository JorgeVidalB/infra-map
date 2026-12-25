import { afterEach, describe, expect, it, vi } from "vitest";

import { CLIENT_IP_HEADER, GATEWAY_HEADER } from "./headers.ts";
import worker, * as entry from "./worker.ts";
import type { Env } from "./worker.ts";

const KEY = "clave-de-prueba";

function env(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: { fetch: async () => new Response("web") },
    PUBLIC_HOST: "app.example.com",
    API_ORIGIN: "https://api.example.net",
    API_GATEWAY_KEY: KEY,
    ...overrides,
  };
}

function stubApi(response: () => Response | Promise<Response>) {
  const api = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>(async () => response());
  vi.stubGlobal("fetch", api);
  return api;
}

afterEach(() => vi.unstubAllGlobals());

describe("worker de la web", () => {
  it("solo exporta el handler: con otra cosa, Cloudflare no lo arranca", () => {
    expect(Object.keys(entry)).toEqual(["default"]);
  });

  it("sirve la web fuera de /api", async () => {
    const api = stubApi(() => new Response("api"));
    const paths = ["/", "/apis", "/assets/x.js"];
    const texts = await Promise.all(
      paths.map(async (path) =>
        (await worker.fetch(new Request(`https://app.example.com${path}`), env())).text(),
      ),
    );
    expect(texts).toEqual(["web", "web", "web"]);
    expect(api).not.toHaveBeenCalled();
  });

  it("reenvía /api sin el prefijo, con la clave y la ip", async () => {
    const api = stubApi(() => Response.json({ ok: true }));
    const response = await worker.fetch(
      new Request("https://app.example.com/api/v1/auth/session?a=1", {
        method: "POST",
        body: "{}",
        headers: {
          origin: "https://app.example.com",
          "cf-connecting-ip": "203.0.113.7",
          "x-forwarded-for": "198.51.100.1",
          [GATEWAY_HEADER]: "falsa",
          [CLIENT_IP_HEADER]: "198.51.100.1",
        },
      }),
      env(),
    );
    expect(await response.json()).toEqual({ ok: true });
    const [url, init] = api.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://api.example.net/v1/auth/session?a=1");
    expect(init).toMatchObject({ method: "POST", redirect: "manual", cache: "no-store" });
    const headers = new Headers(init?.headers);
    expect(headers.get("origin")).toBe("https://app.example.com");
    expect(headers.get(GATEWAY_HEADER)).toBe(KEY);
    expect(headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(headers.has("x-forwarded-for")).toBe(false);
  });

  it("no reenvía la ip que diga quien llama", async () => {
    const api = stubApi(() => new Response());
    const request = new Request("https://app.example.com/api/v1/x", {
      headers: { [CLIENT_IP_HEADER]: "198.51.100.1" },
    });
    await worker.fetch(request, env());
    expect(new Headers(api.mock.calls[0]?.[1].headers).has(CLIENT_IP_HEADER)).toBe(false);
  });

  it("nunca sale del origen de la API", async () => {
    const api = stubApi(() => new Response());
    await worker.fetch(new Request("https://app.example.com/api/v1//evil.example/x"), env());
    expect(api.mock.calls[0]?.[0].origin).toBe("https://api.example.net");
  });

  it.each([
    "/api",
    "/api/health",
    "/api/ready",
    "/api/v1/jobs/1/claim",
    "/api/v1/tasks/dispatch",
    "/api/v1/../ready",
  ])("%s no es pública", async (path) => {
    const api = stubApi(() => new Response());
    const response = await worker.fetch(new Request(`https://app.example.com${path}`), env());
    expect(response.status).toBe(404);
    expect(api).not.toHaveBeenCalled();
  });

  it.each<Partial<Env>>([
    { API_ORIGIN: undefined },
    { API_GATEWAY_KEY: undefined },
    { PUBLIC_HOST: "otra.example.com" },
    { PUBLIC_HOST: undefined },
  ])("sin API o en otro dominio es solo el visor: %o", async (overrides) => {
    const api = stubApi(() => new Response("api"));
    const request = new Request("https://app.example.com/api/v1/auth/session");
    expect(await (await worker.fetch(request, env(overrides))).text()).toBe("web");
    expect(api).not.toHaveBeenCalled();
  });

  it("si la API no responde, un 502 sin detalles", async () => {
    stubApi(() => Promise.reject(new Error("https://api.example.net caída")));
    const response = await worker.fetch(new Request("https://app.example.com/api/v1/x"), env());
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "bad_gateway" });
  });
});
