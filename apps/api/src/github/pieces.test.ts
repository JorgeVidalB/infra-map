import { generateKeyPairSync } from "node:crypto";

import { renderTemplate } from "@infra-map/templates";
import { describe, expect, it } from "vitest";

import { GithubError } from "./http.ts";
import { pieceCreator, type PieceRequest } from "./pieces.ts";

// Añadir una pieza con un PR (ADR-062), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const sha = (letter: string) => letter.repeat(40);
const [HEAD, TREE, APPS, MANIFEST] = [sha("a"), sha("c"), sha("d"), sha("e")];
const ROOT = "/repos/nova/web";
const CREATE = "POST /app/installations/7/access_tokens";
const REVOKE = "DELETE /installation/token";
const REFS = `POST ${ROOT}/git/refs`;
const PULLS = `POST ${ROOT}/pulls`;
const TREES = `POST ${ROOT}/git/trees`;
const COMMITS = `POST ${ROOT}/git/commits`;
const DROP = `DELETE ${ROOT}/git/refs/heads/infra-map/n1`;
const BLOB = `GET ${ROOT}/git/blobs/${MANIFEST}`;
const treeRoute = (tree: string) => `GET ${ROOT}/git/trees/${tree}`;
const API: PieceRequest = { template: "api-go", name: "pagos", folder: "apps" };
const WEB: PieceRequest = { template: "web-react", name: "panel", folder: "apps" };

type Entry = [path: string, type?: string, sha?: string];
const tree = (entries: Entry[], truncated = false) =>
  Response.json({
    truncated,
    tree: entries.map(([path, type = "tree", id = sha("f")]) => ({ path, type, sha: id })),
  });
const manifest = (text: string) => {
  const content = Buffer.from(text);
  return Response.json({
    encoding: "base64",
    size: content.length,
    content: content.toString("base64"),
  });
};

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
    [treeRoute(TREE)]: () =>
      tree([
        ["apps", "tree", APPS],
        ["README.md", "blob"],
      ]),
    [treeRoute(APPS)]: () => tree([["web"]]),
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
  const creator = pieceCreator({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch });
  const bodyOf = (route: string) => calls.find((call) => call.route === route)?.body;
  return { creator, bodyOf, routes: () => calls.map((call) => call.route) };
}

const failed = (problem: string) => ({ ok: false, problem });

describe("proponer una pieza", () => {
  it("crea solo los archivos de la plantilla, en su carpeta, y abre el PR", async () => {
    const { creator, bodyOf, routes } = setup();
    expect(await creator.propose(REPO, { ...API, id: "n1" })).toStrictEqual({
      ok: true,
      value: 12,
    });
    expect(bodyOf(CREATE)).toStrictEqual({
      repository_ids: [42],
      permissions: { contents: "write", pull_requests: "write", metadata: "read" },
    });
    expect(bodyOf(TREES)).toStrictEqual({
      base_tree: TREE,
      tree: renderTemplate("api-go", "pagos").map(({ path, text }) => ({
        path: `apps/pagos/${path}`,
        mode: "100644",
        type: "blob",
        content: text,
      })),
    });
    expect(bodyOf(COMMITS)).toStrictEqual({
      message: "feat: añadir pagos",
      tree: sha("1"),
      parents: [HEAD],
    });
    expect(bodyOf(REFS)).toStrictEqual({ ref: "refs/heads/infra-map/n1", sha: sha("2") });
    expect(bodyOf(PULLS)).toMatchObject({ head: "infra-map/n1", base: "main" });
    expect(bodyOf(PULLS)?.["body"]).toContain("no se publica sola en internet");
    expect(bodyOf(PULLS)?.["body"]).toContain("licencia MIT-0");
    expect(bodyOf(PULLS)?.["body"]).toContain(
      "**Qué añade:** Un servicio que responde a peticiones",
    );
    expect(routes().slice(-5)).toStrictEqual([TREES, COMMITS, REFS, PULLS, REVOKE]);
  });

  it("si la carpeta ya existe, no escribe nada", async () => {
    const { creator, routes } = setup({ [treeRoute(APPS)]: () => tree([["pagos"]]) });
    expect(await creator.propose(REPO, { ...API, id: "n1" })).toStrictEqual(failed("folder_taken"));
    expect(routes().filter((route) => route.startsWith("POST"))).toStrictEqual([CREATE]);
  });

  it("si GitHub rechaza el PR, borra la rama", async () => {
    const { creator, routes } = setup({ [PULLS]: () => new Response("{}", { status: 422 }) });
    await expect(creator.propose(REPO, { ...API, id: "n1" })).rejects.toThrow(GithubError);
    expect(routes()).toContain(DROP);
  });

  it("sin permiso en GitHub, lo dice", async () => {
    const { creator } = setup({ [CREATE]: () => new Response("{}", { status: 404 }) });
    expect(await creator.propose(REPO, { ...API, id: "n1" })).toStrictEqual(
      failed("editing_disabled"),
    );
  });
});

describe("comprobar", () => {
  it("solo pide leer y no escribe", async () => {
    const { creator, bodyOf, routes } = setup();
    expect(await creator.check(REPO, API)).toStrictEqual({ ok: true, value: null });
    expect(bodyOf(CREATE)).toMatchObject({ permissions: { contents: "read", metadata: "read" } });
    expect(routes().filter((route) => route.startsWith("POST"))).toStrictEqual([CREATE]);
  });

  it.each<[string, Entry[], string, unknown]>([
    ["la carpeta que la contiene no existe", [], "nueva", { ok: true, value: null }],
    ["va en la raíz", [["web"]], "", { ok: true, value: null }],
    ["hay otra con otras mayúsculas", [["Pagos"]], "", failed("folder_taken")],
    ["hay un archivo con ese nombre", [["pagos", "blob"]], "", failed("folder_taken")],
    ["la que la contiene es un archivo", [["src", "blob"]], "src", failed("folder_taken")],
    ["la que la contiene tiene otras mayúsculas", [["Src"]], "src", failed("folder_taken")],
    ["la que la contiene es otro repositorio", [["src", "commit"]], "src", failed("folder_taken")],
  ])("%s", async (_name, entries, folder, expected) => {
    const { creator } = setup({ [treeRoute(TREE)]: () => tree(entries) });
    expect(await creator.check(REPO, { ...API, folder })).toStrictEqual(expected);
  });

  it("si GitHub no da la lista entera, no se fía", async () => {
    const { creator } = setup({ [treeRoute(TREE)]: () => tree([], true) });
    await expect(creator.check(REPO, API)).rejects.toThrow(GithubError);
  });

  it.each<[string, Entry[], string, unknown]>([
    ["pnpm", [["pnpm-workspace.yaml", "blob"]], "", failed("js_workspace")],
    ["npm o yarn", [], '{"workspaces":["apps/*"]}', failed("js_workspace")],
    ["un package.json sin grupo", [], '{"name":"x"}', { ok: true, value: null }],
    ["un package.json mal escrito", [], "{", { ok: true, value: null }],
    ["un package.json que no es un objeto", [], "null", { ok: true, value: null }],
  ])("la web, en un proyecto con %s", async (_name, entries, text, expected) => {
    const { creator } = setup({
      [treeRoute(TREE)]: () =>
        tree([["apps", "tree", APPS], ["package.json", "blob", MANIFEST], ...entries]),
      [BLOB]: () => manifest(text),
    });
    expect(await creator.check(REPO, WEB)).toStrictEqual(expected);
  });

  it("una API sí se puede añadir a un grupo de JavaScript", async () => {
    const { creator } = setup({
      [treeRoute(TREE)]: () => tree([["pnpm-workspace.yaml", "blob"]]),
    });
    expect(await creator.check(REPO, API)).toStrictEqual({ ok: true, value: null });
  });
});
