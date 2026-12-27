import type { TaskState } from "../api/parse.ts";

export const TASK_STATE_NAMES: Record<TaskState, string> = {
  pending: "Pendiente",
  doing: "En curso",
  review: "Por comprobar",
  done: "Hecha",
  discarded: "Descartada",
};
