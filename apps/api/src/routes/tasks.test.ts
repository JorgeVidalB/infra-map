import { createHmac } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { sha256Hex } from "../auth/secret.ts";
import { failJob } from "../db/jobs.ts";
import { createProject } from "../db/projects.ts";
import { analysisJob, githubRepository } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import type { Task } from "../google/tasks.ts";
import type { LaunchedJob } from "../jobs/launcher.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";

// La API en Cloud Run (ADR-058, P5 y P6), con Google y GitHub simulados: sin temporizadores, todo pasa
// dentro de una petición.

const DISPATCH = "/v1/tasks/dispatch";
const REFRESH = "/v1/tasks/refresh";
const SECRET = "firma-de-prueba-de-los-avisos-de-github";

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let tasks: Task[] = [];
let launched: LaunchedJob[] = [];
let asked: number[] = [];
let googleFails = false;
let count = 0;

beforeAll(async () => {
  database = await testDatabase();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  tasks = [];
  launched = [];
  asked = [];
  googleFails = false;
  app = buildApp({ logLevel: "silent", graphMaxBytes: 1024 }, database.db, {
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    gatewayKeys: ["g".repeat(43)],
    webhookSecret: SECRET,
    jobs: {
      opener: {
        open: async ({ githubId }) => {
          asked.push(githubId);
          return { ok: true, token: "permiso", fullName: "nova/web", commit: "c".repeat(40) };
        },
        discard: async () => {},
      },
      launcher: {
        run: async (job) => {
          if (googleFails) throw new Error("google");
          launched.push(job);
          return "launched";
        },
      },
      tasks: {
        createTask: async (task) => {
          tasks.push(task);
        },
        verifyTask: async (token) => token === "identidad",
      },
    },
  });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  await database.asOwner(async (owner) => {
    await owner.delete(analysisJob);
    await owner.delete(githubRepository);
  });
});

async function connect(githubId: number, installationId: number, queued: boolean) {
  count += 1;
  const workspaceId = await createWorkspace(database.db, `Tareas ${count}`);
  const { id: projectId } = await createProject(database.db, workspaceId, "web");
  await database.asOwner(async (owner) => {
    await owner.insert(githubRepository).values({
      workspaceId,
      projectId,
      githubId,
      installationId,
      fullName: `nova/web-${githubId}`,
    });
    if (queued) await owner.insert(analysisJob).values({ workspaceId, projectId });
  });
}

const post = (url: string, payload: object = {}, token = "identidad") =>
  app.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${token}` } });

it("sin la identidad de las tareas, 401", async () => {
  expect((await post(DISPATCH, {}, "otra")).statusCode).toBe(401);
  expect((await app.inject({ method: "POST", url: REFRESH })).statusCode).toBe(401);
  expect(tasks).toStrictEqual([]);
});

it("reparte dentro de la petición y pide volver cuando venza el plazo", async () => {
  await connect(1, 7, true);
  expect((await post(DISPATCH)).statusCode).toBe(204);
  expect(launched).toHaveLength(1);
  const [job] = await database.asOwner((owner) => owner.select().from(analysisJob));
  expect(tasks).toHaveLength(1);
  expect(tasks[0]?.path).toBe(DISPATCH);
  expect(tasks[0]?.at?.getTime()).toBeGreaterThan(job?.leaseUntil?.getTime() ?? Infinity);
  expect(tasks[0]?.name).toBe(`dispatch-${tasks[0]?.at?.getTime()}`);
});

it("sin trabajos no pide más llamadas, y la base puede dormir", async () => {
  expect((await post(DISPATCH)).statusCode).toBe(204);
  expect(tasks).toStrictEqual([]);
});

it("si Google no arranca el contenedor, vuelve al acabar la espera", async () => {
  googleFails = true;
  await connect(1, 7, true);
  await post(DISPATCH);
  const [job] = await database.asOwner((owner) => owner.select().from(analysisJob));
  expect(job?.state).toBe("queued");
  expect(tasks).toHaveLength(1);
  expect(tasks[0]?.at?.getTime()).toBeGreaterThan(job?.runAfter.getTime() ?? Infinity);
});

it("cuando un análisis acaba, avisa para que empiece otro", async () => {
  await connect(1, 7, true);
  await post(DISPATCH);
  tasks = [];
  const { jobId = "", secret = "" } = launched[0] ?? {};
  const done = await post(`/v1/jobs/${jobId}/failure`, { code: "internal" }, secret);
  expect(done.statusCode).toBe(204);
  expect(tasks).toStrictEqual([{ path: DISPATCH }]);
  expect(
    await failJob(database.db, { jobId, secretHash: sha256Hex(secret) }, "internal", {
      retry: false,
    }),
  ).toBe(false);
});

it("el repaso pide una llamada por repositorio, y cada una pregunta a GitHub por el suyo", async () => {
  await connect(1, 7, false);
  await connect(1, 7, false);
  await connect(2, 8, false);
  expect((await post(REFRESH)).statusCode).toBe(204);
  expect(asked).toStrictEqual([]);
  expect(tasks.map(({ body }) => body)).toHaveLength(2);
  expect(tasks).toContainEqual({ path: REFRESH, body: { githubId: 2 } });

  tasks = [];
  await post(REFRESH, { githubId: 2 });
  expect(asked).toStrictEqual([2]);
  // Había código nuevo: queda pedido el reparto.
  expect(tasks).toStrictEqual([{ path: DISPATCH }]);
  const jobs = await database.asOwner((owner) =>
    owner.select().from(analysisJob).where(eq(analysisJob.state, "queued")),
  );
  expect(jobs).toHaveLength(1);
});

it("un aviso de GitHub solo deja pedida la comprobación", async () => {
  const body = JSON.stringify({
    ref: "refs/heads/main",
    repository: { id: 2, default_branch: "main" },
  });
  const signature = createHmac("sha256", SECRET).update(body).digest("hex");
  const response = await app.inject({
    method: "POST",
    url: "/v1/github/webhook",
    payload: body,
    headers: {
      "content-type": "application/json",
      "x-github-event": "push",
      "x-hub-signature-256": `sha256=${signature}`,
      "x-infra-map-gateway": "g".repeat(43),
    },
  });
  expect(response.statusCode).toBe(204);
  expect(asked).toStrictEqual([]);
  expect(tasks).toStrictEqual([{ path: REFRESH, body: { githubId: 2 } }]);
});
