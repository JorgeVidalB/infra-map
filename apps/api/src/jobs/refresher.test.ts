import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import type { TestDatabase } from "../test/db.ts";
import { testDatabase } from "../test/db.ts";
import { createProject } from "../db/projects.ts";
import { analysisJob, githubRepository, repositoryChecks } from "../db/schema.ts";
import { createWorkspace } from "../db/workspaces.ts";
import type { ChecksReader } from "../github/checks.ts";
import type { OpenResult, RepositoryOpener } from "../github/repository.ts";
import { createRefresher, type Refresher } from "./refresher.ts";

// Repaso de los repositorios conectados (ADR-057), con un GitHub simulado.

const COMMIT = "c".repeat(40);
const HOUR_MS = 3_600_000;

let database: TestDatabase;
let refresher: Refresher | undefined;

beforeAll(async () => {
  database = await testDatabase();
});

afterEach(async () => {
  refresher?.close();
  await database.asOwner((owner) => owner.delete(githubRepository));
});

afterAll(async () => {
  await database.close();
});

async function connected(githubId: number): Promise<string> {
  const workspaceId = await createWorkspace(database.db, "Equipo");
  const { id } = await createProject(database.db, workspaceId, "web");
  await database.asOwner((owner) =>
    owner
      .insert(githubRepository)
      .values({ workspaceId, projectId: id, githubId, installationId: 1, fullName: "nova/web" }),
  );
  return id;
}

function setup(answer: (githubId: number) => OpenResult, everyMs = HOUR_MS, checks?: ChecksReader) {
  const discarded: string[] = [];
  const asked: number[] = [];
  const wake = vi.fn<() => Promise<void>>(async () => {});
  const onError = vi.fn<(error: unknown) => void>();
  const opener: RepositoryOpener = {
    open: async ({ githubId }) => {
      asked.push(githubId);
      return answer(githubId);
    },
    discard: async (token) => void discarded.push(token),
  };
  refresher = createRefresher({
    db: database.db,
    opener,
    checks,
    dispatcher: { wake, close: async () => {} },
    everyMs,
    onError,
  });
  return { refresher, discarded, asked, wake, onError };
}

const opened = (githubId: number): OpenResult => ({
  ok: true,
  token: `permiso-${githubId}`,
  fullName: "nova/web",
  commit: COMMIT,
});

const withoutFirst = (githubId: number): OpenResult =>
  githubId === 1 ? { ok: false, problem: "no_access" } : opened(githubId);

const queued = () =>
  database.asOwner((owner) =>
    owner
      .select({ projectId: analysisJob.projectId })
      .from(analysisJob)
      .where(eq(analysisJob.state, "queued")),
  );

it("pide analizar lo que cambió en cualquier workspace y anula cada permiso", async () => {
  const [first, seen, second] = [await connected(1), await connected(2), await connected(3)];
  await database.asOwner((owner) =>
    owner
      .update(githubRepository)
      .set({ seenCommitSha: COMMIT })
      .where(eq(githubRepository.projectId, seen)),
  );
  const { refresher: started, discarded, wake, onError } = setup(opened);
  started.start();
  await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(2));
  const projects = (await queued()).map((row) => row.projectId);
  expect(projects.toSorted()).toStrictEqual([first, second].toSorted());
  expect(discarded.toSorted()).toStrictEqual(["permiso-1", "permiso-2", "permiso-3"]);
  expect(onError).not.toHaveBeenCalled();
});

it("un repositorio que falla no deja a los demás sin repasar", async () => {
  await connected(1);
  await connected(2);
  const project = await connected(3);
  const {
    refresher: started,
    wake,
    onError,
  } = setup((githubId) => {
    if (githubId === 1) throw new Error("fallo");
    return githubId === 2 ? { ok: false, problem: "no_access" } : opened(githubId);
  });
  started.start();
  await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1));
  expect(await queued()).toStrictEqual([{ projectId: project }]);
  await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
});

it("un repositorio que estaba vacío se analiza solo cuando recibe código", async () => {
  const projectId = await connected(1);
  await database.asOwner(async (owner) => {
    const [repo] = await owner.select().from(githubRepository);
    await owner.insert(analysisJob).values({
      workspaceId: repo?.workspaceId ?? "",
      projectId,
      state: "failed",
      error: "empty",
      finishedAt: new Date(),
    });
  });
  let answer: OpenResult = { ok: false, problem: "empty" };
  const { refresher: started, wake } = setup(() => answer);
  await started.check({});
  expect(await queued()).toStrictEqual([]);
  answer = opened(1);
  await started.check({});
  expect(await queued()).toStrictEqual([{ projectId }]);
  expect(wake).toHaveBeenCalledTimes(1);
});

it("repasa cada cierto tiempo hasta que se cierra", async () => {
  await connected(1);
  const { refresher: started, asked, wake } = setup(opened, 5);
  started.start();
  await vi.waitFor(() => expect(asked.length).toBeGreaterThan(2));
  expect(wake).toHaveBeenCalledTimes(1);
  started.close();
  // El que estaba a medias puede terminar; después, ninguno más.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const total = asked.length;
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked).toHaveLength(total);
});

it("lee las comprobaciones de los que puede abrir, y un fallo ahí no impide analizar", async () => {
  await connected(1);
  await connected(2);
  const project = await connected(3);
  const read = vi.fn<ChecksReader["read"]>(async ({ githubId }) => {
    if (githubId === 2) throw new Error("fallo");
    return { allowed: true, items: [] };
  });
  const { refresher: started, wake, onError } = setup(withoutFirst, HOUR_MS, { read });
  await started.check({});
  expect(read.mock.calls.map(([repo]) => repo.githubId).toSorted()).toStrictEqual([2, 3]);
  expect(wake).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledTimes(1);
  const rows = await database.asOwner((owner) => owner.select().from(repositoryChecks));
  expect(rows).toMatchObject([{ projectId: project, allowed: true }]);
});
