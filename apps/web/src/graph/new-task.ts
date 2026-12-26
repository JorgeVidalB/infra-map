/**
 * De un problema del informe a los datos de una tarea (ADR-064). Los textos vienen de un archivo no
 * confiable y la API rechaza símbolos invisibles y textos largos: se limpian aquí.
 */
import type { TaskFields, TaskPiece } from "../api/parse.ts";
import { oneLine } from "./instructions.ts";
import type { ProblemLevel } from "@infra-map/graph-schema/problems";
import type { ReportProblem } from "./report.ts";

/** Los máximos de la API. */
export const TASK_TITLE_MAX = 200;
export const TASK_DETAIL_MAX = 5000;
export const TASK_PIECES_MAX = 20;

const PRIORITY: Record<ProblemLevel, TaskFields["priority"]> = {
  urgent: "high",
  important: "normal",
  improvement: "low",
};

/** Sin partir un carácter por la mitad. */
const cut = (text: string, max: number) => [...text].slice(0, max).join("").trim();

export const EMPTY_TASK: TaskFields = {
  title: "",
  detail: "",
  priority: "normal",
  pieces: [],
  assigneeId: null,
};

export function taskPiece({ id, name }: TaskPiece): TaskPiece {
  // Un nombre que se queda en nada no se admite.
  return { id, name: cut(oneLine(name), TASK_TITLE_MAX) || id };
}

export function taskFromProblem({ title, level, places }: ReportProblem): TaskFields {
  const pieces = new Map(
    places.map(({ nodeId, nodeName }) => [nodeId, taskPiece({ id: nodeId, name: nodeName })]),
  );
  return {
    ...EMPTY_TASK,
    title: cut(oneLine(title), TASK_TITLE_MAX) || "Problema del informe",
    priority: PRIORITY[level],
    pieces: [...pieces.values()].slice(0, TASK_PIECES_MAX),
  };
}

/** El texto pegado, como lo admite la API: con sus líneas y sin símbolos invisibles peligrosos. */
export function cleanDetail(text: string): string {
  return text
    .replaceAll(/\r\n?/g, "\n")
    .replaceAll(/[\p{Cs}\u202A-\u202E\u2066-\u2069]|(?![\n\t])\p{Cc}/gu, "")
    .trim();
}
