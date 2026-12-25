import { createHmac } from "node:crypto";
import { PassThrough } from "node:stream";

import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.ts";
import { createProject } from "../db/projects.ts";
import { analysisJob, githubRepository } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import { WEBHOOK_MAX_BYTES } from "../domain/limits.ts";
import type { OpenResult } from "../github/repository.ts";
import { testDatabase, type TestDatabase } from "../test/db.ts";
import { fakeGithub, GITHUB_WEB_ORIGIN as WEB } from "../test/github.ts";

// Avisos de GitHub (ADR-057), con avisos inventados y un GitHub simulado.

const SECRET = "firma-de-prueba-de-los-avisos-de-github";
const COMMIT = "c".repeat(40);
const NEWER = "d".repeat(40);
const REPO_ID = 42;

let database: TestDatabase;
let app: ReturnType<typeof buildApp>;
let asked: { installationId: number; githubId: number }[] = [];
let answer: OpenResult;
let logs = "";

const opened = (commit: string): OpenResult => ({
  ok: true,
  token: "permiso",
  fullName: "nova/web",
  commit,
});

function build(webhookSecret: string | undefined) {
  const logStream = new PassThrough();
  logStream.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  return buildApp({ logLevel: "info", graphMaxBytes: 1024 }, database.db, {
    login: { webOrigin: WEB },
    github: fakeGithub().client,
    webhookSecret,
    logStream,
    jobs: {
      opener: {
        open: async ({ installationId, githubId }) => {
          asked.push({ installationId, githubId });
          return answer;
        },
        discard: async () => {},
      },
      launcher: {
        run: (_job, signal) =>
          new Promise((resolve) => {
            if (signal.aborted) resolve("killed");
            signal.addEventListener("abort", () => resolve("killed"));
          }),
      },
    },
  });
}

beforeAll(async () => {
  database = await testDatabase();
});

beforeEach(() => {
  asked = [];
  logs = "";
  answer = opened(NEWER);
  app = build(SECRET);
});

afterEach(async () => {
  await app.close();
  await database.asOwner((owner) => owner.delete(githubRepository));
});

afterAll(async () => {
  await database.close();
});

/** Un proyecto conectado y con su último commit ya analizado. */
async function connected(githubId = REPO_ID, installationId = 7) {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const { id } = await createProject(database.db, workspaceId, "web");
  await database.asOwner((owner) =>
    owner.insert(githubRepository).values({
      workspaceId,
      projectId: id,
      githubId,
      installationId,
      fullName: "nova/web",
      seenCommitSha: COMMIT,
    }),
  );
  return id;
}

const sign = (body: string, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

function send(event: string, body: string, headers: Record<string, string> = {}) {
  return app.inject({
    method: "POST",
    url: "/v1/github/webhook",
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-hub-signature-256": sign(body),
      ...headers,
    },
    payload: body,
  });
}

const push = (ref = "refs/heads/rama/principal", id = REPO_ID) =>
  JSON.stringify({ ref, repository: { id, default_branch: "rama/principal", secreto: "nova" } });
const installation = (action: string, id = 7) => JSON.stringify({ action, installation: { id } });

const jobOf = async (projectId: string) =>
  (
    await database.asOwner((owner) =>
      owner.select().from(analysisJob).where(eq(analysisJob.projectId, projectId)),
    )
  )[0];

const accessOf = async (projectId: string) =>
  (
    await database.asOwner((owner) =>
      owner.select().from(githubRepository).where(eq(githubRepository.projectId, projectId)),
    )
  )[0]?.access;

describe("la firma", () => {
  it("el ejemplo de la documentación de GitHub", async () => {
    // https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
    expect(sign("Hello, World!", "It's a Secret to Everybody")).toBe(
      "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    );
  });

  it.each([
    ["falta", ""],
    ["es de otro secreto", sign(push(), "otro")],
    ["es de otro cuerpo", sign(push("refs/heads/otra"))],
    ["no tiene la forma", "sha256=abc"],
    ["es SHA-1", `sha1=${"a".repeat(40)}`],
  ])("401 si %s, sin hablar con GitHub", async (_case, signature) => {
    await connected();
    const response = await send("push", push(), { "x-hub-signature-256": signature });
    expect(response.statusCode).toBe(401);
    expect(asked).toStrictEqual([]);
  });

  it("sin secreto configurado, la ruta no existe", async () => {
    await app.close();
    app = build(undefined);
    expect((await send("push", push())).statusCode).toBe(404);
  });
});

describe("código nuevo", () => {
  it("en la rama por defecto, pide analizar el repositorio en todos sus workspaces", async () => {
    const [one, two, other] = [await connected(), await connected(), await connected(43)];
    expect((await send("push", push())).statusCode).toBe(204);
    expect(asked).toHaveLength(2);
    expect(await jobOf(one)).toBeDefined();
    expect(await jobOf(two)).toBeDefined();
    expect(await jobOf(other)).toBeUndefined();
  });

  it("en otra rama o una etiqueta, nada", async () => {
    await connected();
    await send("push", push("refs/heads/otra"));
    await send("push", push("refs/tags/rama/principal"));
    expect(asked).toStrictEqual([]);
  });

  it("un aviso viejo o repetido no analiza lo que ya se analizó", async () => {
    answer = opened(COMMIT);
    const projectId = await connected();
    await send("push", push());
    await send("push", push());
    expect(await jobOf(projectId)).toBeUndefined();
  });
});

describe("el permiso", () => {
  it.each(["installation", "installation_repositories"])(
    "%s pregunta por los de esa instalación; si los quitaron, se apunta",
    async (event) => {
      const [mine, other] = [await connected(), await connected(43, 8)];
      answer = { ok: false, problem: "no_access" };
      expect((await send(event, installation("deleted"))).statusCode).toBe(204);
      expect(asked).toStrictEqual([{ installationId: 7, githubId: REPO_ID }]);
      expect(await accessOf(mine)).toBe("removed");
      expect(await accessOf(other)).toBe("ok");
      // Aunque el permiso vuelva, hace falta que un dueño lo conecte otra vez.
      answer = opened(NEWER);
      await send(event, installation("added"));
      expect(await accessOf(mine)).toBe("removed");
      expect(await jobOf(mine)).toBeUndefined();
    },
  );

  it("un aviso de baja no cambia nada si GitHub sigue dando permiso", async () => {
    answer = opened(COMMIT);
    const projectId = await connected();
    await send("installation", installation("deleted"));
    expect(await accessOf(projectId)).toBe("ok");
  });

  it("al reanudar una app suspendida, sigue solo", async () => {
    const projectId = await connected();
    answer = { ok: false, problem: "suspended" };
    await send("installation", installation("suspend"));
    expect(await accessOf(projectId)).toBe("suspended");
    answer = opened(NEWER);
    await send("installation", installation("unsuspend"));
    expect(await accessOf(projectId)).toBe("ok");
    expect(await jobOf(projectId)).toBeDefined();
  });

  it("si GitHub no responde, no se da por perdido", async () => {
    const projectId = await connected();
    answer = { ok: false, problem: "github" };
    await send("installation", installation("deleted"));
    expect(await accessOf(projectId)).toBe("ok");
  });

  it("lo que esperaba en la cola termina", async () => {
    const projectId = await connected();
    await database.asOwner(async (owner) => {
      const [repo] = await owner
        .select()
        .from(githubRepository)
        .where(eq(githubRepository.projectId, projectId));
      await owner.insert(analysisJob).values({
        workspaceId: repo!.workspaceId,
        projectId,
        runAfter: new Date(Date.now() + 3_600_000),
      });
    });
    answer = { ok: false, problem: "no_access" };
    await send("installation", installation("deleted"));
    expect(await jobOf(projectId)).toMatchObject({ state: "failed", error: "no_access" });
    const open = await database.asOwner((owner) =>
      owner.$count(
        analysisJob,
        and(eq(analysisJob.projectId, projectId), eq(analysisJob.state, "queued")),
      ),
    );
    expect(open).toBe(0);
  });
});

describe("otros avisos", () => {
  it("lo que no se usa responde bien y no hace nada", async () => {
    await connected();
    expect((await send("ping", "{}")).statusCode).toBe(204);
    expect((await send("issues", "esto no es JSON")).statusCode).toBe(204);
    expect(asked).toStrictEqual([]);
  });

  it.each(["{", "[]", '{"ref":1}', JSON.stringify({ ref: "x", repository: { id: -1 } })])(
    "un cuerpo firmado con otra forma es 400: %s",
    async (body) => {
      expect((await send("push", body)).statusCode).toBe(400);
    },
  );

  it("rechaza lo que pasa del tamaño máximo y otros formatos", async () => {
    const big = JSON.stringify({ relleno: "x".repeat(WEBHOOK_MAX_BYTES) });
    expect((await send("push", big)).statusCode).toBe(413);
    const form = { "content-type": "application/x-www-form-urlencoded" };
    expect((await send("push", push(), form)).statusCode).toBe(415);
  });

  it("el registro no guarda el contenido ni la firma", async () => {
    await connected();
    await send("push", push());
    expect(logs).toContain("aviso de github");
    expect(logs).not.toContain("nova");
    expect(logs).not.toContain(sign(push()).slice(7));
  });
});
