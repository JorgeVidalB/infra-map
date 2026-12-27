/** El traspaso de un proyecto (ADR-065), con las mismas reglas que `parse.ts`. */
import { isUuid } from "./ids.ts";
import { date, isRecord, longText, parseList, text } from "./parse.ts";

export const HANDOVER_STEPS = ["before", "code", "keys", "access", "protection", "map"] as const;
export type HandoverStep = (typeof HANDOVER_STEPS)[number];
export const HANDOVER_STATES = ["pending", "done", "skipped"] as const;
export type HandoverState = (typeof HANDOVER_STATES)[number];
export const HANDOVER_NOTE_MAX = 500;
export const HANDOVER_ACCOUNT_MAX = 200;

export interface HandoverMark {
  state: HandoverState;
  note: string;
}

export interface HandoverItem extends HandoverMark {
  closedAt: Date | undefined;
  /** Quién lo cerró, si se sabe. */
  closedBy: string | undefined;
}

export interface HandoverAccount extends HandoverItem {
  /** Sin él, nadie la ha tocado: sale del mapa. */
  id: string | undefined;
  name: string;
  fromMap: boolean;
}

export interface Handover {
  steps: (HandoverItem & { step: HandoverStep })[];
  accounts: HandoverAccount[];
}

function parseHandoverItem(data: Record<string, unknown>): HandoverItem | undefined {
  const state = HANDOVER_STATES.find((value) => value === data.state);
  const note = longText(data.note, 2 * HANDOVER_NOTE_MAX);
  return state && note !== undefined
    ? { state, note, closedAt: date(data.closedAt), closedBy: text(data.closedBy) }
    : undefined;
}

export function parseHandover(data: unknown): Handover | undefined {
  if (!isRecord(data)) return undefined;
  const steps = parseList(data.steps, (value) => {
    const step = HANDOVER_STEPS.find((name) => name === value.step);
    const item = parseHandoverItem(value);
    return step && item ? { step, ...item } : undefined;
  });
  const accounts = parseList(data.accounts, (value): HandoverAccount | undefined => {
    const name = longText(value.name, 2 * HANDOVER_ACCOUNT_MAX);
    const item = parseHandoverItem(value);
    if (!name || !item || typeof value.fromMap !== "boolean") return undefined;
    if (value.id !== null && !isUuid(value.id)) return undefined;
    return { id: value.id ?? undefined, name, fromMap: value.fromMap, ...item };
  });
  return steps && accounts ? { steps, accounts } : undefined;
}
