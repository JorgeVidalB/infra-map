import { describe, expect, it } from "vitest";
import { ALERT_RULE_IDS, ruleMark } from "./alert-rules.ts";
import { findProblems, summarizeProblems } from "./problems.ts";
import type { Finding, Graph } from "./schema.ts";

const finding = (more: Partial<Finding> = {}): Finding => ({
  nodeId: "web",
  lens: "security",
  severity: "warn",
  message: "x",
  ...more,
});
const COMPLETE: Graph["coverage"] = { complete: true, languages: [], gaps: [] };
const RULES = ALERT_RULE_IDS.map(ruleMark);
const GO = { name: "Go", files: 3, status: "analyzed" } as const;
const SHELL = { name: "Shell", files: 2, status: "unsupported" } as const;
const light = (findings: Finding[], coverage = COMPLETE) =>
  summarizeProblems(findProblems(findings), coverage, RULES).light;

describe("problemas de un grafo (ADR-047)", () => {
  it("agrupa por regla, o por mensaje si no la conoce", () => {
    const known = { ruleId: "security/env-file" };
    const problems = findProblems([
      finding({ ...known, message: "a" }),
      finding({ ...known, message: "b" }),
      finding({ ruleId: "__proto__", message: "a" }),
      finding({ ruleId: "__proto__", message: "b" }),
      finding({ severity: "info" }),
    ]);
    expect(problems.map(({ findings }) => findings.length)).toEqual([2, 1, 1]);
  });

  it("cada problema toma el nivel de su aviso más grave", () => {
    const rule = { ruleId: "deployment/docker-root" };
    expect(findProblems([finding(rule)])[0]?.level).toBe("improvement");
    expect(findProblems([finding(rule), finding({ ...rule, severity: "error" })])[0]?.level).toBe(
      "urgent",
    );
  });

  it("la luz: rojo, amarillo, verde aunque haya mejoras, y gris si falta algo por mirar", () => {
    const improvement = finding({ ruleId: "deployment/docker-root" });
    expect(light([finding({ severity: "error" })])).toBe("red");
    expect(light([finding()])).toBe("amber");
    expect(light([improvement])).toBe("green");
    expect(light([], { ...COMPLETE, complete: false })).toBe("gray");
    expect(summarizeProblems([], undefined, RULES).light).toBe("gray");
  });

  it("con código sin analizar nunca es verde (ADR-067)", () => {
    const gap = { repo: "x", path: "app/", reason: "no-owner", language: "Go", files: 1 } as const;
    const pending = (more: Partial<NonNullable<Graph["coverage"]>>) =>
      summarizeProblems([], { complete: true, languages: [GO], gaps: [], ...more }, RULES);
    expect(pending({})).toMatchObject({ light: "green", pending: "none", scriptCount: 0 });
    expect(pending({ gaps: [gap] })).toMatchObject({ light: "gray", pending: "code" });
    expect(pending({ gaps: [{ ...gap, reason: "skipped" }] }).light).toBe("gray");
    expect(pending({ languages: [GO, { ...SHELL, name: "PowerShell" }] }).light).toBe("gray");
    expect(pending({ complete: false })).toMatchObject({ light: "gray", pending: "unfinished" });
    expect(summarizeProblems([], undefined, RULES).pending).toBe("unknown");
  });

  it("un mapa sin todas las reglas de ahora nunca es verde, pero conserva sus problemas (ADR-070)", () => {
    const pending = { light: "gray", pending: "rules" };
    expect(summarizeProblems([], COMPLETE, undefined)).toMatchObject(pending);
    expect(summarizeProblems([], COMPLETE, RULES.slice(1))).toMatchObject(pending);
    const problems = findProblems([finding({ severity: "error" })]);
    expect(summarizeProblems(problems, COMPLETE, undefined).light).toBe("red");
  });

  it("los scripts .sh no quitan el verde, salvo que no haya otro código", () => {
    expect(summarizeProblems([], { ...COMPLETE, languages: [GO, SHELL] }, RULES)).toMatchObject({
      light: "green",
      scriptCount: 2,
    });
    expect(summarizeProblems([], { ...COMPLETE, languages: [SHELL] }, RULES)).toMatchObject({
      light: "gray",
      pending: "code",
    });
  });

  it("las mejoras no cuentan como problemas", () => {
    const problems = findProblems([
      finding({ severity: "error" }),
      finding({ message: "y" }),
      finding({ ruleId: "deployment/docker-root" }),
    ]);
    expect(summarizeProblems(problems, COMPLETE, RULES)).toMatchObject({
      problemCount: 2,
      urgentCount: 1,
      improvementCount: 1,
    });
  });
});
