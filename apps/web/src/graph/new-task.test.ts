import { describe, expect, it } from "vitest";
import { cleanDetail, TASK_PIECES_MAX, TASK_TITLE_MAX, taskFromProblem } from "./new-task.ts";
import type { ReportProblem } from "./report.ts";

const place = (nodeId: string, nodeName = nodeId) => ({
  nodeId,
  nodeName,
  viewId: "root",
  message: "x",
});
const problem = (more: Partial<ReportProblem> = {}): ReportProblem => ({
  key: "k",
  level: "urgent",
  lens: "security",
  title: "Clave a la vista",
  places: [place("web")],
  placeCount: 1,
  ...more,
});

describe("tarea desde un problema (ADR-064)", () => {
  it("toma el título, la prioridad y cada pieza una vez", () => {
    expect(
      taskFromProblem(problem({ places: [place("web"), place("web"), place("api")] })),
    ).toEqual({
      title: "Clave a la vista",
      detail: "",
      priority: "high",
      pieces: [
        { id: "web", name: "web" },
        { id: "api", name: "api" },
      ],
      assigneeId: null,
    });
  });

  it("deja los textos como los admite la API", () => {
    const places = Array.from({ length: 30 }, (_, i) => place(`n${i}`, "a\u202Eb\n"));
    const task = taskFromProblem(problem({ title: `\n${"🙁".repeat(300)}`, places }));
    expect([...task.title]).toHaveLength(TASK_TITLE_MAX);
    expect(task.title.isWellFormed()).toBe(true);
    expect(task.pieces).toHaveLength(TASK_PIECES_MAX);
    expect(task.pieces[0]?.name).toBe("a b");
    expect(taskFromProblem(problem({ places: [place("web", "\u200B")] })).pieces[0]?.name).toBe(
      "web",
    );
  });

  it("un mensaje pegado conserva sus líneas y pierde lo invisible", () => {
    expect(cleanDetail(" Hola:\r\n\tno\u0000 llega\u202E 👨‍👩‍👧 \n")).toBe("Hola:\n\tno llega 👨‍👩‍👧");
  });
});
