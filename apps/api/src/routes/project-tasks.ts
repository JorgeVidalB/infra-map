import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { looksLikeSecret } from "@infra-map/override/secrets";

import type { Db } from "../db/database.ts";
import { listHealth } from "../db/health.ts";
import {
  createTask,
  deleteTask,
  listTasks,
  type TaskChange,
  updateTask,
} from "../db/project-tasks.ts";
import { disableEditing } from "../db/proposals.ts";
import { findLinkable, findOpenPulls, linkPull, savePulls, unlinkPull } from "../db/task-pulls.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_TASK_PULLS_CHECKED } from "../domain/limits.ts";
import type { InstalledRepository } from "../github/installation.ts";
import type { PullReader } from "../github/pulls.ts";
import { HttpError } from "../http-error.ts";
import { type Identity, identityOf } from "./identity.ts";
import { asUnavailable } from "./proposals.ts";
import {
  CreateTaskBody,
  HealthList,
  LinkPullBody,
  NoContent,
  ProjectParams,
  Task,
  TaskList,
  TaskParams,
  UpdateTaskBody,
  WorkspaceParams,
} from "./schemas.ts";

// Tareas de un proyecto (ADR-064): pedidos del cliente y problemas del informe. Las de Cloud Tasks,
// que no tienen nada que ver, están en tasks.ts.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export interface ProjectTaskRoutesOptions {
  readonly db: Db;
  /** Pregunta por los PR con la app de cambios. Sin él, no se puede enlazar ninguno. */
  readonly pulls: PullReader | undefined;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

/** Solo personas (T8): un token de la CLI no lee ni escribe lo que pide un cliente. */
function personOf(request: { identity: Identity | undefined }) {
  const { workspaceId, userId } = identityOf(request);
  if (userId === undefined) throw new HttpError(403);
  return { workspaceId, userId };
}

/** Un mensaje pegado puede traer una clave: no se guarda. */
function assertNoSecret({ title = "", detail = "", pieces = [] }: TaskChange): void {
  const texts = [title, detail, ...pieces.map((piece) => piece.name)];
  if (texts.some(looksLikeSecret)) throw new DomainError("contains_secret");
}

/** Bajo /v1/workspaces/:workspaceId. Se registra en v1.ts y hereda su autenticación. */
export const projectTaskRoutes: FastifyPluginAsyncTypebox<ProjectTaskRoutesOptions> = async (
  app,
  { db, pulls, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

  app.get(
    "/health",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Cómo está cada proyecto: la luz de su informe y sus tareas sin cerrar",
        security: SECURITY,
        params: WorkspaceParams,
        response: { 200: HealthList },
      },
    },
    async (request, reply) => {
      const { workspaceId } = personOf(request);
      reply.header("cache-control", "no-store");
      return { items: await listHealth(db, workspaceId) };
    },
  );

  app.get(
    "/projects/:projectId/tasks",
    {
      config: { permission: "read", rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Lista las tareas del proyecto, de la más nueva a la más antigua",
        security: SECURITY,
        params: ProjectParams,
        response: { 200: TaskList },
      },
    },
    async (request, reply) => {
      const { workspaceId } = personOf(request);
      reply.header("cache-control", "no-store");
      return { items: await listTasks(db, workspaceId, request.params.projectId) };
    },
  );

  app.post(
    "/projects/:projectId/tasks",
    {
      config: WRITE,
      schema: {
        summary: "Crea una tarea",
        description:
          "409 `already_exists` si ese aviso ya tiene una sin cerrar y `quota_exceeded` si no caben " +
          "más. 422 `contains_secret` si el texto lleva una clave y `not_a_member` si el responsable no " +
          "es del workspace.",
        security: SECURITY,
        params: ProjectParams,
        body: CreateTaskBody,
        response: { 201: Task },
      },
    },
    async (request, reply) => {
      const person = personOf(request);
      const task = request.body;
      if (task.ruleId !== null && task.kind !== "problem") throw new HttpError(400);
      assertNoSecret(task);
      reply.status(201);
      return createTask(db, person, request.params.projectId, task);
    },
  );

  app.patch(
    "/projects/:projectId/tasks/:taskId",
    {
      config: WRITE,
      schema: {
        summary: "Cambia una tarea; solo lo que se manda",
        description:
          "409 `already_exists` al reabrir una tarea si su aviso ya tiene otra. 422 como al crearla.",
        security: SECURITY,
        params: TaskParams,
        body: UpdateTaskBody,
        response: { 200: Task },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      assertNoSecret(request.body);
      const { projectId, taskId } = request.params;
      return updateTask(db, { workspaceId, projectId, taskId }, request.body);
    },
  );

  app.delete(
    "/projects/:projectId/tasks/:taskId",
    {
      config: WRITE,
      schema: {
        summary: "Borra una tarea para siempre",
        security: SECURITY,
        params: TaskParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = personOf(request);
      const { projectId, taskId } = request.params;
      await deleteTask(db, { workspaceId, projectId, taskId });
      return reply.status(204).send(null);
    },
  );

  app.delete(
    "/projects/:projectId/tasks/:taskId/pull",
    {
      config: WRITE,
      schema: {
        summary: "Quita de la tarea su cambio de GitHub, sin tocarlo allí",
        description: "Una tarea sin cerrar vuelve a `pending`.",
        security: SECURITY,
        params: TaskParams,
        response: { 200: Task },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      const { projectId, taskId } = request.params;
      return unlinkPull(db, { workspaceId, projectId, taskId });
    },
  );

  if (pulls === undefined) return;

  const statesOf = async (workspaceId: string, repo: InstalledRepository, numbers: number[]) => {
    const states = await pulls.statesOf(repo, numbers);
    if (states !== undefined) return states;
    await disableEditing(db, workspaceId, repo);
    throw new DomainError("editing_disabled");
  };

  app.put(
    "/projects/:projectId/tasks/:taskId/pull",
    {
      config: WRITE,
      schema: {
        summary: "Enlaza la tarea con el PR que la resuelve, aunque no lo haya propuesto Infra Map",
        description:
          "422 `pull_not_found` si no existe en el repositorio del proyecto y 409 `editing_disabled` " +
          "si no hay permiso para preguntarlo.",
        security: SECURITY,
        params: TaskParams,
        body: LinkPullBody,
        response: { 200: Task },
      },
    },
    async (request) => {
      const { workspaceId } = personOf(request);
      const { projectId, taskId } = request.params;
      const { number } = request.body;
      const key = { workspaceId, projectId, taskId };
      const repo = await findLinkable(db, key);
      let state;
      try {
        state = (await statesOf(workspaceId, repo, [number])).get(number);
      } catch (error) {
        throw asUnavailable(error, request.log);
      }
      if (state === undefined) throw new DomainError("pull_not_found");
      return linkPull(db, key, { githubId: repo.githubId, number, state });
    },
  );

  app.post(
    "/projects/:projectId/tasks/refresh",
    {
      config: WRITE,
      schema: {
        summary: "Mira en GitHub los cambios abiertos de las tareas",
        description: "Al aceptarse uno, su tarea pasa a `review`: la cierra una persona.",
        security: SECURITY,
        params: ProjectParams,
        response: { 204: NoContent },
      },
    },
    async (request, reply) => {
      const { workspaceId } = personOf(request);
      const { projectId } = request.params;
      const open = await findOpenPulls(db, workspaceId, projectId, MAX_TASK_PULLS_CHECKED);
      if (open !== undefined) {
        try {
          const states = await statesOf(workspaceId, open.repo, open.numbers);
          await savePulls(db, { workspaceId, projectId }, open, states);
        } catch (error) {
          throw asUnavailable(error, request.log);
        }
      }
      return reply.status(204).send(null);
    },
  );
};
