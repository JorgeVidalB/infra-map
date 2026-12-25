import { generateKeyPairSync, verify } from "node:crypto";

import { describe, expect, it } from "vitest";

import { repositoryOpener } from "./repository.ts";

// Permiso de lectura para un repositorio (ADR-056), contra un GitHub simulado.

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const COMMIT = "c".repeat(40);
const CREATE = "POST /app/installations/7/access_tokens";
const HEAD = "GET /repos/nova/web/commits/heads%2Frama%2Fprincipal";
const REVOKE = "DELETE /installation/token";
const ACCESS = {
  token: "permiso-de-lectura",
  repositories: [{ id: 42, full_name: "nova/web", default_branch: "rama/principal" }],
};

function fakeGithub(answers: Record<string, () => Response> = {}) {
  const calls: { route: string; authorization: string; body: unknown }[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () => Response.json(ACCESS, { status: 201 }),
    [HEAD]: () => new Response(COMMIT),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = `${init?.method ?? "GET"} ${url.pathname}`;
    calls.push({
      route,
      authorization: new Headers(init?.headers).get("authorization") ?? "",
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    });
    const answer = routes[route];
    if (url.origin !== "https://api.github.com" || answer === undefined) throw new TypeError(route);
    return answer();
  };
  const opener = repositoryOpener({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch });
  return { opener, calls };
}

const decode = (part = "") => JSON.parse(Buffer.from(part, "base64url").toString()) as unknown;

const status = (code: number, headers = {}) => new Response("{}", { status: code, headers });

describe("abrir un repositorio", () => {
  it("pide lectura de ese único repositorio y da el último commit", async () => {
    const { opener, calls } = fakeGithub();
    expect(await opener.open(REPO)).toStrictEqual({
      ok: true,
      token: ACCESS.token,
      fullName: "nova/web",
      commit: COMMIT,
    });
    expect(calls.map((call) => call.route)).toStrictEqual([CREATE, HEAD]);
    expect(calls[0]?.body).toStrictEqual({
      repository_ids: [42],
      permissions: { contents: "read", metadata: "read" },
    });
    expect(calls[1]?.authorization).toBe(`Bearer ${ACCESS.token}`);
  });

  it("se identifica con un JWT firmado que dura menos de 10 minutos", async () => {
    const { opener, calls } = fakeGithub();
    await opener.open(REPO);
    const [header, claims, signature = ""] = (calls[0]?.authorization ?? "").slice(7).split(".");
    expect(decode(header)).toStrictEqual({ alg: "RS256", typ: "JWT" });
    const { iss, iat, exp } = decode(claims) as { iss: string; iat: number; exp: number };
    expect(iss).toBe("Iv23.prueba");
    expect(exp - iat).toBeLessThan(600);
    const signed = Buffer.from(`${header}.${claims}`);
    expect(verify("RSA-SHA256", signed, publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it.each<[string, string, () => Response]>([
    ["no_access", CREATE, () => status(404)],
    ["suspended", CREATE, () => status(403)],
    ["no_access", CREATE, () => status(422)],
    ["github", CREATE, () => status(403, { "x-ratelimit-remaining": "0" })],
    ["github", CREATE, () => status(401)],
    ["github", CREATE, () => status(503)],
    ["github", CREATE, () => Response.json({ ...ACCESS, repositories: [] })],
    ["empty", HEAD, () => status(409)],
    ["github", HEAD, () => status(500)],
    ["github", HEAD, () => new Response("<html>")],
  ])("%s si %s falla", async (problem, route, answer) => {
    const { opener, calls } = fakeGithub({ [route]: answer });
    expect(await opener.open(REPO)).toStrictEqual({ ok: false, problem });
    // El permiso que ya se dio se anula.
    expect(calls.filter((call) => call.route === REVOKE)).toHaveLength(route === HEAD ? 1 : 0);
  });

  it("no acepta un permiso para otro repositorio, y lo anula", async () => {
    const other = { ...ACCESS, repositories: [{ ...ACCESS.repositories[0], id: 43 }] };
    const { opener, calls } = fakeGithub({ [CREATE]: () => Response.json(other) });
    expect(await opener.open(REPO)).toStrictEqual({ ok: false, problem: "github" });
    expect(calls.map((call) => call.route)).toStrictEqual([CREATE, REVOKE]);
  });
});
