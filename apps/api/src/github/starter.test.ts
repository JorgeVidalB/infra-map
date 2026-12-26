import { createHash, generateKeyPairSync } from "node:crypto";

import { renderProject } from "@infra-map/templates/project";
import { describe, expect, it } from "vitest";

import { GithubError } from "./http.ts";
import { FIRST_README, projectStarter } from "./starter.ts";

// Llenar un repositorio vacío (ADR-063), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const PIECES = { web: true, api: "api-go" } as const;
const sha = (letter: string) => letter.repeat(40);
const [FIRST, TREE, NEW_TREE, NEW] = [sha("a"), sha("b"), sha("c"), sha("d")];
const ROOT = "/repos/nova/tienda";
const CREATE = "POST /app/installations/7/access_tokens";
const REVOKE = "DELETE /installation/token";
const HEAD = `GET ${ROOT}/commits/heads%2Fmain`;
const README = `PUT ${ROOT}/contents/README.md`;
const COMMIT = `GET ${ROOT}/git/commits/${FIRST}`;
const LIST = `GET ${ROOT}/git/trees/${TREE}`;
const TREES = `POST ${ROOT}/git/trees`;
const COMMITS = `POST ${ROOT}/git/commits`;
const MOVE = `PATCH ${ROOT}/git/refs/heads/main`;
const README_SHA = createHash("sha1")
  .update(`blob ${Buffer.byteLength(FIRST_README)}\0${FIRST_README}`)
  .digest("hex");

const list = (entries: { path: string; sha: string }[], truncated = false) =>
  Response.json({ truncated, tree: entries });
const refuse = (status: number) => () => new Response("{}", { status });

function setup(answers: Record<string, () => Response> = {}) {
  const calls: { route: string; body: Record<string, unknown> }[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () =>
      Response.json({
        token: "permiso",
        repositories: [{ id: 42, full_name: "nova/tienda", default_branch: "main" }],
      }),
    [HEAD]: refuse(409),
    [README]: () => Response.json({ commit: { sha: FIRST } }, { status: 201 }),
    [COMMIT]: () => Response.json({ tree: { sha: TREE }, parents: [] }),
    [LIST]: () => list([{ path: "README.md", sha: README_SHA }]),
    [TREES]: () => Response.json({ sha: NEW_TREE }, { status: 201 }),
    [COMMITS]: () => Response.json({ sha: NEW }, { status: 201 }),
    [MOVE]: () => Response.json({}),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = `${init?.method ?? "GET"} ${url.pathname}`;
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ route, body });
    const answer = routes[route];
    if (answer === undefined) throw new TypeError(route);
    return answer();
  };
  const starter = projectStarter({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch });
  return {
    start: () => starter.start(REPO, PIECES),
    bodyOf: (route: string) => calls.find((call) => call.route === route)?.body,
    routes: () => calls.map((call) => call.route),
  };
}

const NOT_EMPTY = { ok: false, problem: "repository_not_empty" };

describe("llenar un repositorio vacío", () => {
  it("escribe el primer archivo y después todos los demás, sin forzar", async () => {
    const { start, bodyOf, routes } = setup();
    expect(await start()).toStrictEqual({ ok: true });
    expect(bodyOf(CREATE)).toStrictEqual({
      repository_ids: [42],
      permissions: { contents: "write", metadata: "read" },
    });
    expect(bodyOf(TREES)).toStrictEqual({
      base_tree: TREE,
      tree: renderProject("tienda", PIECES).map(({ path, text }) => ({
        path,
        mode: "100644",
        type: "blob",
        content: text,
      })),
    });
    expect(bodyOf(COMMITS)).toMatchObject({ tree: NEW_TREE, parents: [FIRST] });
    expect(bodyOf(MOVE)).toStrictEqual({ sha: NEW, force: false });
    expect(routes().slice(-4)).toStrictEqual([TREES, COMMITS, MOVE, REVOKE]);
  });

  it("si se quedó a medias, sigue sin repetir el primero", async () => {
    const { start, routes } = setup({ [HEAD]: () => new Response(FIRST) });
    expect(await start()).toStrictEqual({ ok: true });
    expect(routes()).not.toContain(README);
  });

  it.each<[string, Record<string, () => Response>]>([
    ["un README de otra persona", { [LIST]: () => list([{ path: "README.md", sha: sha("e") }]) }],
    [
      "más archivos",
      {
        [LIST]: () =>
          list([
            { path: "README.md", sha: README_SHA },
            { path: "src", sha: sha("e") },
          ]),
      },
    ],
    [
      "historia anterior",
      { [COMMIT]: () => Response.json({ tree: { sha: TREE }, parents: [{ sha: sha("e") }] }) },
    ],
    [
      "una lista incompleta",
      { [LIST]: () => list([{ path: "README.md", sha: README_SHA }], true) },
    ],
  ])("con %s, no escribe nada", async (_name, answers) => {
    const { start, routes } = setup({ [HEAD]: () => new Response(FIRST), ...answers });
    expect(await start()).toStrictEqual(NOT_EMPTY);
    expect(routes().filter((route) => /^(?:POST|PUT|PATCH)/.test(route))).toStrictEqual([CREATE]);
  });

  it("si alguien sube código a la vez, no lo pisa", async () => {
    const { start } = setup({ [MOVE]: refuse(422) });
    expect(await start()).toStrictEqual(NOT_EMPTY);
  });

  it("si GitHub falla, lo dice y anula el permiso", async () => {
    const { start, routes } = setup({ [COMMITS]: refuse(500) });
    await expect(start()).rejects.toThrow(GithubError);
    expect(routes().at(-1)).toBe(REVOKE);
    expect(routes()).not.toContain(MOVE);
  });

  it("sin permiso en GitHub, lo dice", async () => {
    const { start } = setup({ [CREATE]: refuse(404) });
    expect(await start()).toStrictEqual({ ok: false, problem: "editing_disabled" });
  });
});
