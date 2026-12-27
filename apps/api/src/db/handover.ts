import type { Graph } from "@infra-map/graph-schema";
import { and, asc, count, desc, eq } from "drizzle-orm";

import { databasesOf, servicesOf } from "../domain/delivery.ts";
import { DomainError } from "../domain/errors.ts";
import { MAX_HANDOVER_ACCOUNTS } from "../domain/limits.ts";
import type { Db } from "./database.ts";
import type { Chooser } from "./github.ts";
import {
  analysisRun,
  appUser,
  HANDOVER_STEPS,
  type HandoverState,
  type HandoverStep,
  handoverStep,
  project,
} from "./schema.ts";
import { withScope } from "./scope.ts";

// Traspaso de un proyecto (ADR-065, C9 y C10): lo hace la persona, y aquí se apunta qué está hecho.

interface HandoverItem {
  readonly state: HandoverState;
  readonly note: string;
  /** Cuándo se cerró y quién, si dio su nombre y sigue teniendo cuenta. */
  readonly closedAt: string | null;
  readonly closedBy: string | null;
}

export interface HandoverView {
  /** Todos, en su orden. */
  readonly steps: (HandoverItem & { readonly step: HandoverStep; readonly account?: undefined })[];
  /** Los servicios y las bases de datos del último mapa, y las cuentas añadidas a mano. */
  readonly accounts: (HandoverItem & {
    /** `null` si nadie la ha tocado: sale del mapa. */
    readonly id: string | null;
    readonly name: string;
    readonly fromMap: boolean;
  })[];
}

export interface HandoverMark {
  readonly state: HandoverState;
  readonly note: string;
}

/** Un paso, o la cuenta de un servicio por su nombre. */
export type HandoverTarget =
  | { readonly step: HandoverStep; readonly account?: undefined }
  | { readonly step: "account"; readonly account: string };

const UNTOUCHED: HandoverItem = { state: "pending", note: "", closedAt: null, closedBy: null };

const ofProject = (workspaceId: string, projectId: string) =>
  and(eq(handoverStep.workspaceId, workspaceId), eq(handoverStep.projectId, projectId));

async function mapAccounts(tx: Db, workspaceId: string, projectId: string): Promise<string[]> {
  const [run] = await tx
    .select({ graph: analysisRun.graph })
    .from(analysisRun)
    .where(and(eq(analysisRun.workspaceId, workspaceId), eq(analysisRun.projectId, projectId)))
    .orderBy(desc(analysisRun.createdAt), desc(analysisRun.id))
    .limit(1);
  if (run === undefined) return [];
  // Se validó al guardarlo.
  const graph = run.graph as unknown as Graph;
  // SQLite es un archivo del propio programa: no tiene cuenta.
  const databases = databasesOf(graph).filter((item) => item.name !== "SQLite");
  const names = [...servicesOf(graph), ...databases].map((item) => item.name);
  return [...new Set(names)].slice(0, MAX_HANDOVER_ACCOUNTS);
}

async function currentHandover(
  tx: Db,
  workspaceId: string,
  projectId: string,
): Promise<HandoverView> {
  const rows = await tx
    .select({
      id: handoverStep.id,
      step: handoverStep.step,
      account: handoverStep.account,
      state: handoverStep.state,
      note: handoverStep.note,
      closedAt: handoverStep.closedAt,
      closedBy: appUser.name,
    })
    .from(handoverStep)
    .leftJoin(appUser, eq(appUser.id, handoverStep.closedBy))
    .where(ofProject(workspaceId, projectId))
    .orderBy(asc(handoverStep.createdAt), asc(handoverStep.id));
  const items = rows.map(({ id, step, account, closedAt, ...row }) => ({
    id,
    step,
    account,
    item: { ...row, closedAt: closedAt?.toISOString() ?? null },
  }));
  const names = await mapAccounts(tx, workspaceId, projectId);
  const saved = new Map(items.filter((row) => row.step === "account").map((r) => [r.account, r]));
  const own = [...saved.keys()].filter((name) => !names.includes(name));
  const toAccount = (name: string, fromMap: boolean) => {
    const row = saved.get(name);
    return Object.assign({ id: row?.id ?? null, name, fromMap }, row?.item ?? UNTOUCHED);
  };
  return {
    steps: HANDOVER_STEPS.map((step) =>
      Object.assign({ step }, items.find((row) => row.step === step)?.item ?? UNTOUCHED),
    ),
    accounts: [
      ...names.map((name) => toAccount(name, true)),
      ...own.map((name) => toAccount(name, false)),
    ],
  };
}

/** `not_found` si el proyecto no existe. Al escribir se bloquea, para contar las cuentas bien. */
async function assertProject(
  tx: Db,
  workspaceId: string,
  projectId: string,
  lock: boolean,
): Promise<void> {
  const query = tx
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.workspaceId, workspaceId), eq(project.id, projectId)));
  const [found] = await (lock ? query.for("update") : query);
  if (found === undefined) throw new DomainError("not_found");
}

export function readHandover(
  db: Db,
  workspaceId: string,
  projectId: string,
): Promise<HandoverView> {
  return withScope(db, { workspaceId }, async (tx) => {
    await assertProject(tx, workspaceId, projectId, false);
    return currentHandover(tx, workspaceId, projectId);
  });
}

/** Marca un paso o una cuenta; una cuenta que no está se añade. */
export function markHandover(
  db: Db,
  { workspaceId, userId }: Chooser,
  projectId: string,
  target: HandoverTarget,
  { state, note }: HandoverMark,
): Promise<HandoverView> {
  const account = target.account ?? "";
  return withScope(db, { workspaceId }, async (tx) => {
    await assertProject(tx, workspaceId, projectId, true);
    const isTarget = and(
      ofProject(workspaceId, projectId),
      eq(handoverStep.step, target.step),
      eq(handoverStep.account, account),
    );
    const [last] = await tx
      .select({ id: handoverStep.id, state: handoverStep.state })
      .from(handoverStep)
      .where(isTarget);
    const closed =
      state === "pending"
        ? { closedAt: null, closedBy: null }
        : { closedAt: new Date(), closedBy: userId };
    if (last === undefined) {
      const [saved] = await tx
        .select({ value: count() })
        .from(handoverStep)
        .where(and(ofProject(workspaceId, projectId), eq(handoverStep.step, "account")));
      if (target.step === "account" && (saved?.value ?? 0) >= MAX_HANDOVER_ACCOUNTS) {
        throw new DomainError("quota_exceeded");
      }
      await tx
        .insert(handoverStep)
        .values({ workspaceId, projectId, step: target.step, account, state, note, ...closed });
    } else {
      // Cambiar solo la nota no cambia quién lo hizo ni cuándo.
      await tx
        .update(handoverStep)
        .set(last.state === state ? { note } : { state, note, ...closed })
        .where(and(ofProject(workspaceId, projectId), eq(handoverStep.id, last.id)));
    }
    return currentHandover(tx, workspaceId, projectId);
  });
}

/** Quita una cuenta. Si sale del mapa, vuelve a quedar pendiente. */
export async function deleteHandoverAccount(
  db: Db,
  workspaceId: string,
  projectId: string,
  accountId: string,
): Promise<void> {
  const deleted = await withScope(db, { workspaceId }, (tx) =>
    tx
      .delete(handoverStep)
      .where(
        and(
          ofProject(workspaceId, projectId),
          eq(handoverStep.id, accountId),
          eq(handoverStep.step, "account"),
        ),
      )
      .returning({ id: handoverStep.id }),
  );
  if (deleted.length === 0) throw new DomainError("not_found");
}
