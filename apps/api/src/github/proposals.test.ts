import { generateKeyPairSync } from "node:crypto";

import { OVERRIDE_MAX_BYTES } from "@infra-map/override";
import { describe, expect, it } from "vitest";

import { GithubError } from "./http.ts";
import { mapProposer, type NewProposal } from "./proposals.ts";

// Proponer cambios con un PR (ADR-060), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const HEAD = "a".repeat(40);
const OLD = "b".repeat(40);
const BRANCH = "infra-map/p1";
const CREATE = "POST /app/installations/7/access_tokens";
const COMMIT = "GET /repos/nova/web/commits/heads%2Fmain";
const FILE = "/repos/nova/web/contents/.infra-map.yaml";
const REFS = "POST /repos/nova/web/git/refs";
const DROP = `DELETE /repos/nova/web/git/refs/heads/${BRANCH}`;
const PULLS = "POST /repos/nova/web/pulls";
const REVOKE = "DELETE /installation/token";
const TEXT = "version: 1\nnodes:\n  - id: app:web\n    name: Web # así\n";
const PROPOSAL: NewProposal = {
  id: "p1",
  edits: [
    { id: "app:web", name: "Tienda" },
    { id: "app:docs", hide: true },
  ],
  mapCommit: HEAD,
  names: new Map([
    ["app:web", "Web"],
    ["app:docs", "Documentación"],
  ]),
};

const status = (code: number) => new Response("{}", { status: code });

function file(text: string | Buffer, sha = "c".repeat(40), more = {}) {
  const content = Buffer.from(text);
  return Response.json({
    type: "file",
    encoding: "base64",
    size: content.length,
    // GitHub parte el base64 en líneas.
    content: content.toString("base64").replaceAll(/(.{60})/g, "$1\n"),
    sha,
    ...more,
  });
}

function setup(answers: Record<string, () => Response> = {}) {
  const calls: { route: string; body: Record<string, unknown> }[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () =>
      Response.json({
        token: "permiso",
        repositories: [{ id: 42, full_name: "nova/web", default_branch: "main" }],
      }),
    [COMMIT]: () => new Response(HEAD),
    [`GET ${FILE}?ref=${HEAD}`]: () => file(TEXT),
    [REFS]: () => Response.json({}, { status: 201 }),
    [`PUT ${FILE}`]: () => Response.json({}),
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
  const proposer = mapProposer({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch });
  const bodyOf = (route: string) => calls.find((call) => call.route === route)?.body;
  return { proposer, calls, bodyOf, routes: () => calls.map((call) => call.route) };
}

const written = (body: Record<string, unknown> | undefined) =>
  Buffer.from(String(body?.["content"]), "base64").toString();

describe("proponer", () => {
  it("crea una rama nueva, cambia solo ese archivo, abre el PR y anula el permiso", async () => {
    const { proposer, bodyOf, routes } = setup();
    expect(await proposer.propose(REPO, PROPOSAL)).toStrictEqual({ ok: true, number: 12 });
    expect(bodyOf(CREATE)).toStrictEqual({
      repository_ids: [42],
      permissions: { contents: "write", pull_requests: "write", metadata: "read" },
    });
    expect(bodyOf(REFS)).toStrictEqual({ ref: `refs/heads/${BRANCH}`, sha: HEAD });
    const put = bodyOf(`PUT ${FILE}`);
    expect(put).toMatchObject({ branch: BRANCH, sha: "c".repeat(40) });
    expect(written(put)).toBe(`${TEXT.replace("Web #", "Tienda #")}\nhide:\n  - app:docs\n`);
    expect(bodyOf(PULLS)).toMatchObject({ head: BRANCH, base: "main" });
    expect(bodyOf(PULLS)?.["body"]).toContain(
      "- `Web`: pasa a llamarse `Tienda`.\n- `Documentación`: se oculta.",
    );
    expect(routes().slice(-4)).toStrictEqual([REFS, `PUT ${FILE}`, PULLS, REVOKE]);
  });

  it("en el PR, un nombre no puede mencionar a nadie, y la descripción no va", async () => {
    const { proposer, bodyOf } = setup();
    const edits = [{ id: "app:web", name: "` @nova `` #1", description: "Hola @nova" }];
    await proposer.propose(REPO, { ...PROPOSAL, edits, names: new Map([["app:web", "W`\neb"]]) });
    expect(bodyOf(PULLS)?.["body"]).toContain(
      "- `W eb`: pasa a llamarse `@nova #1` y cambia su descripción.",
    );
    expect(bodyOf(PULLS)?.["body"]).not.toContain("Hola");
  });

  it("crea el archivo si no existe", async () => {
    const { proposer, bodyOf } = setup({ [`GET ${FILE}?ref=${HEAD}`]: () => status(404) });
    expect(await proposer.propose(REPO, PROPOSAL)).toStrictEqual({ ok: true, number: 12 });
    const put = bodyOf(`PUT ${FILE}`);
    expect(put).not.toHaveProperty("sha");
    expect(written(put)).toContain("name: Tienda");
  });

  it("con un mapa de otro commit, solo sigue si el archivo es el mismo", async () => {
    const old = `GET ${FILE}?ref=${OLD}`;
    const from = (answer: () => Response) =>
      setup({ [old]: answer }).proposer.propose(REPO, { ...PROPOSAL, mapCommit: OLD });
    expect(await from(() => file(TEXT))).toMatchObject({ ok: true });
    const outdated = { ok: false, problem: "map_outdated" };
    expect(await from(() => file("version: 1\n", "d".repeat(40)))).toStrictEqual(outdated);
    expect(await from(() => status(404))).toStrictEqual(outdated);
    // Un mapa subido por la CLI no dice de qué commit es.
    expect(
      await setup().proposer.propose(REPO, { ...PROPOSAL, mapCommit: undefined }),
    ).toMatchObject({ ok: true });
  });

  it.each<[string, string, () => Response]>([
    ["mal escrito", "invalid_file", () => file("nodes: [")],
    ["que no es UTF-8", "invalid_file", () => file(Buffer.from([0xff, 0xfe, 0x41]))],
    [
      "demasiado grande",
      "invalid_file",
      () => file(TEXT, undefined, { size: OVERRIDE_MAX_BYTES + 1 }),
    ],
    [
      "que ya dice lo mismo",
      "no_changes",
      () => file("version: 1\nnodes: [{ id: app:web, name: Tienda }]\nhide: [app:docs]\n"),
    ],
  ])("con un archivo %s no escribe nada", async (_name, problem, answer) => {
    const { proposer, routes } = setup({ [`GET ${FILE}?ref=${HEAD}`]: answer });
    expect(await proposer.propose(REPO, PROPOSAL)).toStrictEqual({ ok: false, problem });
    expect(routes()).not.toContain(REFS);
    expect(routes().at(-1)).toBe(REVOKE);
  });

  it.each([403, 404, 422])("sin permiso (%i) lo dice", async (code) => {
    const { proposer } = setup({ [CREATE]: () => status(code) });
    expect(await proposer.propose(REPO, PROPOSAL)).toStrictEqual({
      ok: false,
      problem: "editing_disabled",
    });
  });

  it("si falla a medias, borra la rama y anula el permiso", async () => {
    const { proposer, routes } = setup({ [PULLS]: () => status(422) });
    await expect(proposer.propose(REPO, PROPOSAL)).rejects.toBeInstanceOf(GithubError);
    expect(routes().slice(-2)).toStrictEqual([DROP, REVOKE]);
  });

  it("si la rama ya existe, no la toca", async () => {
    const { proposer, routes } = setup({ [REFS]: () => status(422) });
    await expect(proposer.propose(REPO, PROPOSAL)).rejects.toBeInstanceOf(GithubError);
    expect(routes().slice(-2)).toStrictEqual([REFS, REVOKE]);
  });

  it("no sigue con el permiso de otro repositorio", async () => {
    const { proposer, routes } = setup({
      [CREATE]: () =>
        Response.json({
          token: "permiso",
          repositories: [{ id: 43, full_name: "nova/web", default_branch: "main" }],
        }),
    });
    await expect(proposer.propose(REPO, PROPOSAL)).rejects.toBeInstanceOf(GithubError);
    expect(routes()).toStrictEqual([CREATE, REVOKE]);
  });
});

const stateWith = (answers: Record<string, () => Response>) =>
  setup(answers).proposer.stateOf(REPO, 12);
const pull = (state: string, merged: boolean) => ({
  "GET /repos/nova/web/pulls/12": () => Response.json({ state, merged }),
});

describe("cómo está el PR", () => {
  it("distingue abierto, aceptado, cerrado y sin permiso", async () => {
    expect(await stateWith(pull("open", false))).toBe("open");
    expect(await stateWith(pull("closed", true))).toBe("merged");
    expect(await stateWith(pull("closed", false))).toBe("closed");
    expect(await stateWith({ [CREATE]: () => status(404) })).toBe("disabled");
  });

  it("pide solo lectura", async () => {
    const { proposer, bodyOf } = setup(pull("open", false));
    await proposer.stateOf(REPO, 12);
    expect(bodyOf(CREATE)?.["permissions"]).toStrictEqual({
      pull_requests: "read",
      metadata: "read",
    });
  });
});
