import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { alertFixer, type NewFix } from "./fixes.ts";
import { GithubError } from "./http.ts";

// Arreglar avisos con un PR (ADR-061), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const sha = (letter: string) => letter.repeat(40);
const [HEAD, OLD, TREE, OLD_TREE, FILE, OTHER] = ["a", "b", "c", "d", "e", "f"].map(sha) as [
  string,
  string,
  string,
  string,
  string,
  string,
];
const ROOT = "/repos/nova/web";
const CREATE = "POST /app/installations/7/access_tokens";
const REVOKE = "DELETE /installation/token";
const REFS = `POST ${ROOT}/git/refs`;
const PULLS = `POST ${ROOT}/pulls`;
const TREES = `POST ${ROOT}/git/trees`;
const COMMITS = `POST ${ROOT}/git/commits`;
const DROP = `DELETE ${ROOT}/git/refs/heads/infra-map/f1`;
const treeRoute = (tree: string) => `GET ${ROOT}/git/trees/${tree}?recursive=1`;

const status = (code: number) => new Response("{}", { status: code });
const tree = (...entries: [path: string, sha: string, mode?: string][]) =>
  Response.json({
    truncated: false,
    tree: entries.map(([path, id, mode = "100644"]) => ({ path, mode, sha: id, type: "blob" })),
  });
const blob = (content: Buffer, more = {}) =>
  Response.json({
    encoding: "base64",
    size: content.length,
    content: content.toString("base64"),
    ...more,
  });

function setup(answers: Record<string, () => Response> = {}) {
  const calls: { route: string; body: Record<string, unknown> }[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () =>
      Response.json({
        token: "permiso",
        repositories: [{ id: 42, full_name: "nova/web", default_branch: "main" }],
      }),
    [`GET ${ROOT}/commits/heads%2Fmain`]: () => new Response(HEAD),
    [`GET ${ROOT}/git/commits/${HEAD}`]: () => Response.json({ tree: { sha: TREE } }),
    [`GET ${ROOT}/git/commits/${OLD}`]: () => Response.json({ tree: { sha: OLD_TREE } }),
    [treeRoute(TREE)]: () => tree(["src/a.js", FILE, "100755"], ["src/b.js", OTHER]),
    [treeRoute(OLD_TREE)]: () => tree(["src/a.js", FILE], ["src/b.js", FILE]),
    [TREES]: () => Response.json({ sha: sha("1") }, { status: 201 }),
    [COMMITS]: () => Response.json({ sha: sha("2") }, { status: 201 }),
    [REFS]: () => Response.json({}, { status: 201 }),
    [PULLS]: () => Response.json({ number: 12 }, { status: 201 }),
    [DROP]: () => new Response(null, { status: 204 }),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = `${init?.method ?? "GET"} ${url.pathname}${url.search}`;
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ route, body });
    const answer = routes[route];
    if (answer === undefined) throw new TypeError(route);
    return answer();
  };
  const fixer = alertFixer({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch });
  const bodyOf = (route: string) => calls.find((call) => call.route === route)?.body;
  return { fixer, bodyOf, routes: () => calls.map((call) => call.route) };
}

const prepare = (
  { fixer }: ReturnType<typeof setup>,
  paths: readonly string[],
  mapCommit: string = HEAD,
) => fixer.prepare(REPO, { mapCommit, paths });

describe("preparar", () => {
  it("busca los archivos con un permiso de solo lectura", async () => {
    const net = setup();
    expect(await prepare(net, ["src/a.js", "src/nada.js"])).toStrictEqual({
      ok: true,
      commit: HEAD,
      blobs: new Map([["src/a.js", { sha: FILE, mode: "100755" }]]),
    });
    expect(net.bodyOf(CREATE)?.["permissions"]).toStrictEqual({
      contents: "read",
      metadata: "read",
    });
    expect(net.routes().at(-1)).toBe(REVOKE);
  });

  it("con un mapa de otro commit, solo sigue si esos archivos son los mismos", async () => {
    expect(await prepare(setup(), ["src/a.js"], OLD)).toMatchObject({ ok: true, commit: HEAD });
    const outdated = { ok: false, problem: "map_outdated" };
    expect(await prepare(setup(), ["src/a.js", "src/b.js"], OLD)).toStrictEqual(outdated);
    const gone = setup({ [`GET ${ROOT}/git/commits/${OLD}`]: () => status(404) });
    expect(await prepare(gone, ["src/a.js"], OLD)).toStrictEqual(outdated);
  });

  it("nunca toca enlaces simbólicos ni nada que empiece por punto", async () => {
    const net = setup({
      [treeRoute(TREE)]: () =>
        tree(["enlace.js", FILE, "120000"], [".github/workflows/a.js", FILE], ["a/.b/c.js", FILE]),
    });
    const paths = ["enlace.js", ".github/workflows/a.js", "a/.b/c.js"];
    expect(await prepare(net, paths)).toMatchObject({ ok: true, blobs: new Map() });
  });

  it.each([403, 404, 422])("sin permiso (%i) lo dice", async (code) => {
    expect(await prepare(setup({ [CREATE]: () => status(code) }), ["src/a.js"])).toStrictEqual({
      ok: false,
      problem: "editing_disabled",
    });
  });
});

it("lee los textos tal cual, sin los que no son texto o son grandes", async () => {
  const text = "\uFEFFconst ñ = '🙂';\r\n";
  const [big, binary] = [sha("3"), sha("4")];
  const { fixer } = setup({
    [`GET ${ROOT}/git/blobs/${FILE}`]: () => blob(Buffer.from(text)),
    [`GET ${ROOT}/git/blobs/${big}`]: () => blob(Buffer.from("a"), { size: 256 * 1024 + 1 }),
    [`GET ${ROOT}/git/blobs/${binary}`]: () => blob(Buffer.from([0xff, 0xfe])),
  });
  expect(await fixer.read(REPO, [FILE, big, binary])).toStrictEqual(new Map([[FILE, text]]));
});

const FIX: NewFix = {
  id: "f1",
  ruleId: "security/tls-verification-disabled",
  commit: HEAD,
  files: [{ path: "src/a.js", mode: "100755", text: "nuevo", lines: [3, 9] }],
  pending: [{ path: "src/` @nova.php", lines: [4] }],
};

describe("proponer", () => {
  it("un solo commit en una rama nueva, el PR y anula el permiso", async () => {
    const { fixer, bodyOf, routes } = setup();
    expect(await fixer.propose(REPO, FIX)).toBe(12);
    expect(bodyOf(TREES)).toStrictEqual({
      base_tree: TREE,
      tree: [{ path: "src/a.js", mode: "100755", type: "blob", content: "nuevo" }],
    });
    expect(bodyOf(COMMITS)).toMatchObject({ tree: sha("1"), parents: [HEAD] });
    expect(bodyOf(REFS)).toStrictEqual({ ref: "refs/heads/infra-map/f1", sha: sha("2") });
    expect(bodyOf(PULLS)).toMatchObject({ head: "infra-map/f1", base: "main" });
    const body = String(bodyOf(PULLS)?.["body"]);
    expect(body).toContain("- `src/a.js`, líneas 3, 9\n");
    expect(body).toContain("a mano:**\n\n- `src/ @nova.php`, línea 4\n");
    expect(body).toContain("Infra Map no ha ejecutado la aplicación.");
    expect(routes().slice(-3)).toStrictEqual([REFS, PULLS, REVOKE]);
  });

  it("si falla a medias, borra la rama; si la rama ya existe, no la toca", async () => {
    const failed = setup({ [PULLS]: () => status(422) });
    await expect(failed.fixer.propose(REPO, FIX)).rejects.toBeInstanceOf(GithubError);
    expect(failed.routes().slice(-2)).toStrictEqual([DROP, REVOKE]);
    const taken = setup({ [REFS]: () => status(422) });
    await expect(taken.fixer.propose(REPO, FIX)).rejects.toBeInstanceOf(GithubError);
    expect(taken.routes()).not.toContain(DROP);
  });
});
