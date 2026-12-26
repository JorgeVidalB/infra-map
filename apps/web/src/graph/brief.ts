import { instructions, oneLine } from "./instructions.ts";
import { cleanDetail } from "./new-task.ts";
import type { ReportProblem } from "./report.ts";

/** Una tarea como encargo para quien programa (ADR-064). Lo que escribió una persona va marcado como suyo. */
export function brief(
  task: { title: string; detail: string; pieces: readonly { id: string; name: string }[] },
  nodes: readonly { id: string; path: string }[],
  problem: ReportProblem | undefined,
): string {
  const detail = cleanDetail(task.detail);
  const pathOf = ({ id, name }: { id: string; name: string }) =>
    oneLine(nodes.find((node) => node.id === id)?.path ?? name);
  return [
    `Tarea: ${oneLine(task.title)}`,
    ...(detail === ""
      ? []
      : ["", "Mensaje o detalles:", ...detail.split("\n").map((line) => `> ${line}`)]),
    ...(task.pieces.length === 0
      ? []
      : ["", "Piezas afectadas:", ...task.pieces.map((piece) => `- ${pathOf(piece)}`)]),
    ...(problem === undefined ? [] : ["", instructions(problem)]),
  ].join("\n");
}
