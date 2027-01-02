import { describe, expect, it } from "vitest";
import type { Check, Job } from "../api/parse.ts";
import { shortAnalysis } from "./analysis.tsx";
import { shortChecks } from "./checks.tsx";

const job = (state: Job["state"], extra: Partial<Job> = {}) =>
  ({
    state,
    unchanged: false,
    finishedAt: new Date(2026, 11, 31, 12),
    ...extra,
  }) as Job;
const checked = (states: Check["state"][], allowed = true) =>
  ({ allowed, checks: states.map((state) => ({ state })) }) as Parameters<typeof shortChecks>[0];

describe("textos cortos de la tabla de proyectos (ADR-074)", () => {
  it.each<[string, Parameters<typeof shortAnalysis>]>([
    ["Sin permiso", [job("done"), "removed", false]],
    ["App en pausa", [job("done"), "suspended", false]],
    ["Sin analizar", [undefined, "ok", false]],
    ["Analizando…", [job("running"), "ok", false]],
    ["Falló el análisis", [job("failed"), "ok", false]],
    ["Reglas nuevas", [job("done"), "ok", true]],
    ["Al día · 31 dic", [job("done"), "ok", false]],
  ])("mapa: %s", (text, args) => {
    expect(shortAnalysis(...args).text).toBe(text);
  });

  it.each<[string, Parameters<typeof shortChecks>[0]]>([
    ["Sin mirar", undefined],
    ["Falta un permiso", checked([], false)],
    ["Fallaron", checked(["ok", "running", "failed"])],
    ["Comprobando…", checked(["ok", "running"])],
    ["No terminaron", checked(["ok", "stopped"])],
    ["Pasaron", checked(["ok"])],
    ["Sin comprobaciones", checked([])],
  ])("GitHub: %s", (text, item) => {
    expect(shortChecks(item).text).toBe(text);
  });
});
