import { describe, expect, it } from "vitest";
import { reportText, tasksText, urgency, type Health } from "./health.ts";

const NONE = { open: 0, high: 0, review: 0 };
const report = (light: "red" | "amber" | "green" | "gray", problemCount = 0, urgentCount = 0) => ({
  light,
  problemCount,
  urgentCount,
});
const health = (more: Partial<Health>): Health => ({
  projectId: "p",
  report: undefined,
  newRules: false,
  tasks: NONE,
  ...more,
});

describe("salud en la lista de proyectos (ADR-064, T9)", () => {
  it("dice qué pasa con el informe", () => {
    expect(reportText(report("red", 3, 1))).toBe("3 problemas, 1 urgente");
    expect(reportText(report("amber", 1))).toBe("1 problema, sin urgencia");
    expect(reportText(report("green"))).toBe("Sin avisos con las reglas actuales");
    expect(reportText(report("gray"))).toMatch(/falta algo por revisar/);
  });

  it("cuenta las tareas, y calla si no hay", () => {
    expect(tasksText(NONE)).toBeUndefined();
    expect(tasksText({ open: 1, high: 0, review: 0 })).toBe("1 tarea sin cerrar");
    expect(tasksText({ open: 1, high: 1, review: 1 })).toBe(
      "1 tarea por comprobar, de prioridad alta",
    );
    expect(tasksText({ open: 2, high: 0, review: 0 })).toBe("2 tareas sin cerrar");
    expect(tasksText({ open: 4, high: 2, review: 1 })).toBe(
      "4 tareas sin cerrar (2 de prioridad alta, 1 por comprobar)",
    );
  });

  it("lo urgente es un problema urgente, una tarea de prioridad alta o una comprobación que falla", () => {
    expect(urgency(health({ report: report("red", 1, 1) }), false)).toBe(0);
    expect(urgency(health({ tasks: { open: 1, high: 1, review: 0 } }), false)).toBe(0);
    expect(urgency(health({ report: report("green") }), true)).toBe(0);
    expect(urgency(health({ report: report("amber", 1) }), false)).toBe(1);
    expect(urgency(health({ tasks: { open: 1, high: 0, review: 0 } }), false)).toBe(1);
    expect(urgency(health({ report: report("gray") }), false)).toBe(2);
    expect(urgency(undefined, false)).toBe(2);
  });
});
