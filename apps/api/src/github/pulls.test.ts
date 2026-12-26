import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { GithubError } from "./http.ts";
import { pullClient } from "./pulls.ts";

// Cómo están los PR de las tareas (ADR-064), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const CREATE = "POST /app/installations/7/access_tokens";
const REVOKE = "DELETE /installation/token";

function setup(answers: Record<string, () => Response>) {
  const calls: string[] = [];
  const bodies: string[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () =>
      Response.json({
        token: "permiso",
        repositories: [{ id: 42, full_name: "nova/web", default_branch: "main" }],
      }),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = `${init?.method ?? "GET"} ${url.pathname}`;
    calls.push(route);
    if (typeof init?.body === "string") bodies.push(init.body);
    return routes[route]?.() ?? new Response("{}", { status: 404 });
  };
  return {
    calls,
    bodies,
    pulls: pullClient({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch }),
  };
}

const pull = (state: string, merged: boolean) => () => Response.json({ state, merged });

describe("cómo están varios PR", () => {
  it("los mira con un solo permiso de lectura, y deja fuera los que no existen", async () => {
    const { calls, bodies, pulls } = setup({
      "GET /repos/nova/web/pulls/1": pull("open", false),
      "GET /repos/nova/web/pulls/2": pull("closed", true),
      "GET /repos/nova/web/pulls/3": pull("closed", false),
    });
    expect(await pulls.statesOf(REPO, [1, 2, 3, 4])).toStrictEqual(
      new Map([
        [1, "open"],
        [2, "merged"],
        [3, "closed"],
      ]),
    );
    expect(calls.filter((route) => route === CREATE)).toHaveLength(1);
    expect(calls.at(-1)).toBe(REVOKE);
    expect(JSON.parse(bodies[0]!)).toMatchObject({
      permissions: { pull_requests: "read", metadata: "read" },
    });
  });

  it("sin permiso no devuelve nada, y con GitHub caído falla", async () => {
    const without = setup({ [CREATE]: () => new Response("{}", { status: 404 }) });
    expect(await without.pulls.statesOf(REPO, [1])).toBeUndefined();
    const down = setup({
      "GET /repos/nova/web/pulls/1": () => new Response("{}", { status: 502 }),
    });
    await expect(down.pulls.statesOf(REPO, [1])).rejects.toBeInstanceOf(GithubError);
  });
});
