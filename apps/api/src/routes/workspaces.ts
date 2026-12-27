import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";

import { requireSameOrigin } from "../auth/same-origin.ts";
import type { Db } from "../db/database.ts";
import { summarizeWorkspaces } from "../db/workspace-summary.ts";
import { createOwnWorkspace } from "../db/workspaces.ts";
import { CreatedWorkspace, WorkspaceBody, WorkspaceSummaryList } from "./schemas.ts";
import { sessionReader } from "./session.ts";

// Los workspaces de una persona, uno por cliente (ADR-065): crearlos y ver cómo va cada uno. Lo de dentro de
// un workspace está en v1.ts.

export interface WorkspacesOptions {
  readonly db: Db;
  readonly webOrigin: string;
  readonly rateLimit: { readonly write: number; readonly read: number };
}

const MINUTE_MS = 60_000;
const SECURITY = [{ cookieAuth: [] }];

export const workspacesRoutes: FastifyPluginAsyncTypebox<WorkspacesOptions> = async (
  app,
  { db, webOrigin, rateLimit },
) => {
  const requireSession = sessionReader(db);

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (request.method !== "GET") requireSameOrigin(request, webOrigin);
  });

  app.post(
    "",
    {
      config: { rateLimit: { max: rateLimit.write, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Crea un workspace, con la persona de la sesión como dueña",
        description:
          "403 si no tiene permiso para crearlos; 409 `quota_exceeded` si ya es dueña de demasiados.",
        security: SECURITY,
        body: WorkspaceBody,
        response: { 201: CreatedWorkspace },
      },
    },
    async (request, reply) => {
      const { userId } = await requireSession(request, reply);
      const { name } = request.body;
      const id = await createOwnWorkspace(db, userId, name);
      return reply.status(201).send({ id, name });
    },
  );

  app.get(
    "/summary",
    {
      config: { rateLimit: { max: rateLimit.read, timeWindow: MINUTE_MS } },
      schema: {
        summary: "Cómo va cada workspace de la persona: proyectos, los urgentes y tareas abiertas",
        security: SECURITY,
        response: { 200: WorkspaceSummaryList },
      },
    },
    async (request, reply) => {
      const { userId } = await requireSession(request, reply);
      return { items: await summarizeWorkspaces(db, userId) };
    },
  );
};
