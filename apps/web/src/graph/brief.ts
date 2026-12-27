import { instructions, oneLine } from "./instructions.ts";
import { cleanDetail } from "./new-task.ts";
import type { ReportProblem } from "./report.ts";
import type { Task, TaskFields, TaskPull } from "../api/parse.ts";
import type { MapNodes } from "./map-nodes.ts";

export const PRIORITY_LABELS: Record<TaskFields["priority"], string> = {
  high: "Alta",
  normal: "Normal",
  low: "Baja",
};

const PULLS: Record<TaskPull["state"], string> = {
  open: "pendiente de aceptar",
  merged: "aceptado",
  closed: "cerrado sin aceptar",
};

/** Una tarea como encargo para quien programa (ADR-064). Lo que escribió una persona va marcado como suyo. */
export function brief(
  task: Pick<Task, "title" | "detail" | "pieces" | "priority" | "pull">,
  { items, repos }: Pick<MapNodes, "items" | "repos">,
  problem: ReportProblem | undefined,
): string {
  const detail = cleanDetail(task.detail);
  const pieceLine = ({ id, name }: { id: string; name: string }) => {
    const node = items.find((item) => item.id === id);
    const place = node?.place === undefined ? "" : `, en ${node.place}`;
    return `- ${oneLine(`${node?.path ?? name}${place}`)}`;
  };
  return [
    `Tarea: ${oneLine(task.title)}`,
    `Prioridad: ${PRIORITY_LABELS[task.priority].toLowerCase()}`,
    ...(repos.length === 0
      ? []
      : [
          `${repos.length === 1 ? "Repositorio" : "Repositorios"}: ${repos.map(oneLine).join(", ")}`,
        ]),
    ...(task.pull === undefined
      ? []
      : [`Cambio nº ${task.pull.number} (${PULLS[task.pull.state]}): ${task.pull.url}`]),
    ...(detail === ""
      ? []
      : ["", "Mensaje o detalles:", ...detail.split("\n").map((line) => `> ${line}`)]),
    ...(task.pieces.length === 0 ? [] : ["", "Piezas afectadas:", ...task.pieces.map(pieceLine)]),
    ...(problem === undefined ? [] : ["", instructions(problem)]),
  ].join("\n");
}
