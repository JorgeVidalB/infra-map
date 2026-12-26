import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { checksReader } from "./checks.ts";
import { GithubError } from "./http.ts";

// Comprobaciones de GitHub Actions (ADR-059), contra un GitHub simulado.

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const REPO = { installationId: 7, githubId: 42 };
const CREATE = "POST /app/installations/7/access_tokens";
const WORKFLOWS = "GET /repos/nova/web/actions/workflows";
const RUNS = "GET /repos/nova/web/actions/runs";
const REVOKE = "DELETE /installation/token";
const AT = "2026-12-25T10:00:00Z";

const workflow = (id: number, name: string, more = {}) => ({
  id,
  name,
  path: `.github/workflows/${id}.yml`,
  state: "active",
  ...more,
});

let nextRun = 100;
function run(workflowId: number, conclusion: string | null, more = {}) {
  nextRun += 1;
  return {
    id: nextRun,
    workflow_id: workflowId,
    event: "push",
    status: conclusion === null ? "in_progress" : "completed",
    conclusion,
    updated_at: AT,
    head_repository: { id: 42 },
    ...more,
  };
}

const status = (code: number) => new Response("{}", { status: code });

function setup(workflows: object[], runs: object[], answers: Record<string, () => Response> = {}) {
  const calls: { route: string; query: string; body: unknown }[] = [];
  const routes: Record<string, () => Response> = {
    [CREATE]: () =>
      Response.json({
        token: "permiso",
        repositories: [{ id: 42, full_name: "nova/web", default_branch: "rama/principal" }],
      }),
    [WORKFLOWS]: () => Response.json({ workflows }),
    [RUNS]: () => Response.json({ workflow_runs: runs }),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const route = `${init?.method ?? "GET"} ${url.pathname}`;
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ route, query: url.search, body });
    const answer = routes[route];
    if (answer === undefined) throw new TypeError(route);
    return answer();
  };
  return { reader: checksReader({ clientId: "Iv23.prueba", privateKey, fetch: fakeFetch }), calls };
}

/** Nombre y estado de cada comprobación. */
async function states(workflows: object[], runs: object[]) {
  const result = await setup(workflows, runs).reader.read(REPO);
  return result.allowed ? result.items.map(({ name, state }) => `${name}: ${state}`) : undefined;
}

describe("leer las comprobaciones", () => {
  it("pide solo lectura de Actions, mira la rama por defecto y anula el permiso", async () => {
    const last = run(1, "success");
    const { reader, calls } = setup([workflow(1, "CI")], [last, run(1, "failure")]);
    expect(await reader.read(REPO)).toStrictEqual({
      allowed: true,
      items: [{ id: 1, name: "CI", state: "ok", runId: last.id, at: AT }],
    });
    expect(calls[0]?.body).toStrictEqual({
      repository_ids: [42],
      permissions: { actions: "read", metadata: "read" },
    });
    const query = new URLSearchParams(calls.find((call) => call.route === RUNS)?.query);
    expect(query.get("branch")).toBe("rama/principal");
    expect(calls.at(-1)?.route).toBe(REVOKE);
  });

  it.each<[string, string | null]>([
    ["ok", "success"],
    ["ok", "neutral"],
    ["failed", "failure"],
    ["failed", "timed_out"],
    ["failed", "startup_failure"],
    ["stopped", "cancelled"],
    ["stopped", "action_required"],
    ["running", null],
  ])("%s si termina en %s", async (state, conclusion) => {
    expect(await states([workflow(1, "CI")], [run(1, conclusion)])).toStrictEqual([`CI: ${state}`]);
  });

  it("en una rama nuestra también cuenta su PR, pero no el de una copia", async () => {
    const own = run(1, "success", { event: "pull_request" });
    const fork = run(1, "failure", { event: "pull_request", head_repository: { id: 43 } });
    const { reader, calls } = setup([workflow(1, "CI")], [fork, own]);
    expect(await reader.read(REPO, "infra-map/p1")).toMatchObject({
      items: [{ state: "ok", runId: own.id }],
    });
    const query = new URLSearchParams(calls.find((call) => call.route === RUNS)?.query);
    expect(query.get("branch")).toBe("infra-map/p1");
  });

  it("no cuentan las ejecuciones que puede lanzar alguien de fuera", async () => {
    const outside = [
      run(1, "failure", { event: "pull_request" }),
      run(1, "failure", { event: "pull_request_target" }),
      run(1, "failure", { event: "issue_comment" }),
      run(1, "failure", { event: "workflow_run" }),
      run(1, "failure", { head_repository: { id: 43 } }),
      run(1, "failure", { head_repository: null }),
    ];
    expect(await states([workflow(1, "CI")], outside)).toStrictEqual([]);
    expect(await states([workflow(1, "CI")], [...outside, run(1, "success")])).toStrictEqual([
      "CI: ok",
    ]);
  });

  it("tampoco las omitidas, los workflows borrados ni las de Dependabot", async () => {
    const workflows = [
      workflow(1, "CI"),
      workflow(2, "Viejo", { state: "deleted" }),
      workflow(3, "Dependabot Updates", { path: "dynamic/dependabot/dependabot-updates" }),
    ];
    const runs = [
      run(1, "skipped"),
      run(1, "valor-nuevo"),
      run(1, "success"),
      run(2, "failure"),
      run(3, "failure", { event: "dynamic" }),
      run(4, "failure"),
    ];
    expect(await states(workflows, runs)).toStrictEqual(["CI: ok"]);
  });

  it("limpia los nombres, y con muchas deja primero lo que falla", async () => {
    const ids = Array.from({ length: 25 }, (_, index) => index + 1);
    const items = await states(
      ids.map((id) => workflow(id, id === 25 ? "\u202EFalla\u0000 aquí" : `W${id}`)),
      ids.map((id) => run(id, id === 25 ? "failure" : "success")),
    );
    expect(items).toHaveLength(20);
    expect(items?.[0]).toBe("Falla  aquí: failed");
    expect(await states([workflow(1, "x".repeat(500))], [run(1, "success")])).toStrictEqual([
      `${"x".repeat(100)}: ok`,
    ]);
  });

  it("sin el permiso aprobado lo dice, sin tratarlo como un fallo", async () => {
    const { reader, calls } = setup([], [], { [CREATE]: () => status(422) });
    expect(await reader.read(REPO)).toStrictEqual({ allowed: false });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [CREATE, 403, 0],
    [CREATE, 503, 0],
    [WORKFLOWS, 404, 1],
    [RUNS, 500, 1],
  ])("si falla %s con %i, falla y anula el permiso dado", async (route, code, revoked) => {
    const { reader, calls } = setup([], [], { [route]: () => status(code) });
    await expect(reader.read(REPO)).rejects.toBeInstanceOf(GithubError);
    expect(calls.filter((call) => call.route === REVOKE)).toHaveLength(revoked);
  });
});
