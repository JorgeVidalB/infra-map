import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { looksLikeSecret } from "@infra-map/override/secrets";

import type { Db } from "../db/database.ts";
import {
  createTask,
  deleteTask,
  listTasks,
  type TaskChange,
  updateTask,
} from "../db/project-tasks.ts";
import { DomainError } from "../domain/errors.ts";
import { HttpError } from "../http-error.ts";
import { type Identity, identityOf } from "./identity.ts";
import {
  CreateTaskBody,
  NoContent,
  ProjectParams,
  Task,
  TaskList,
  TaskParams,
  UpdateTaskBody,
} from "./schemas.ts";

// Tareas de un proyecto (ADR-064): pedidos del cliente y problemas del informe. Las de Cloud Tasks,
// que no tienen nada que ver, están en tasks.ts.

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export interface ProjectTaskRoutesOptions {
  readonly db: Db;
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
  { db, rateLimit },
) => {
  const WRITE = {
    permission: "write",
    rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS },
  } as const;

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
};
