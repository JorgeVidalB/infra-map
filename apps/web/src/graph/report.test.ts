import novaStore from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import type { Finding, Graph } from "@infra-map/graph-schema";
import { ALERT_RULE_IDS, ruleMark } from "@infra-map/graph-schema/alert-rules";
import { parseGraphJson } from "@infra-map/graph-schema";
import { describe, expect, it } from "vitest";
import { buildReport, MAX_REPORT_PLACES, MAX_REPORT_PROBLEMS } from "./report.ts";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { indexGraph } from "./views.ts";

const COMPLETE = { complete: true, languages: [], gaps: [] };

type Draft = Partial<Finding> & Pick<Finding, "severity">;

const RULES = ALERT_RULE_IDS.map(ruleMark);

function reportOf(drafts: readonly Draft[], coverage?: Graph["coverage"], rules: string[] = RULES) {
  const result = parseGraphJson(novaStore);
  if (!result.ok) throw new Error("el ejemplo no es válido");
  const findings = drafts.map((draft) =>
    Object.assign({ nodeId: "redis", lens: "security", message: "aviso" }, draft),
  ) as Finding[];
  const { coverage: _, ...old } = result.graph;
  const graph = { ...old, analysis: { ...old.analysis, rules } };
  return buildReport(
    indexGraph({ ...graph, findings, ...(coverage === undefined ? {} : { coverage }) }),
  );
}

const JWT = { severity: "error", ruleId: "security/jwt-hardcoded-secret" } as const;
const TLS = { severity: "warn", ruleId: "security/tls-verification-disabled" } as const;
const ROOT = { severity: "warn", ruleId: "deployment/docker-root", lens: "deployment" } as const;

const order = (list: readonly Draft[]) =>
  reportOf(list, COMPLETE).problems.map((problem) => problem.title);

describe("arreglos (ADR-061)", () => {
  it("solo los llevan los problemas que se pueden arreglar con un PR", () => {
    const { problems } = reportOf([TLS, JWT], COMPLETE);
    expect(problems.map((problem) => problem.fix?.ruleId)).toEqual([undefined, TLS.ruleId]);
  });
});

describe("buildReport (tarea 6B.1, ADR-047)", () => {
  it("el semáforo sale del nivel más grave y de la cobertura (F4, F5)", () => {
    expect(reportOf([ROOT, TLS, JWT], COMPLETE).light).toBe("red");
    expect(reportOf([ROOT, TLS], COMPLETE).light).toBe("amber");
    expect(reportOf([ROOT], COMPLETE).light).toBe("green");
    expect(reportOf([{ severity: "info" }, { severity: "ok" }], COMPLETE).light).toBe("green");
    // Sin problemas, pero sin saber si se revisó todo.
    expect(reportOf([ROOT], { ...COMPLETE, complete: false }).light).toBe("gray");
    expect(reportOf([]).light).toBe("gray");
    // Un problema conocido manda aunque el análisis esté incompleto.
    expect(reportOf([TLS], { ...COMPLETE, complete: false }).light).toBe("amber");
  });

  it("si al mapa le faltan reglas de ahora, lo dice una vez y no dice que las buscó (ADR-070)", () => {
    const some = RULES.filter((rule) => !rule.startsWith("security/secret-"));
    const old = reportOf([TLS], COMPLETE, some);
    expect(old).toMatchObject({ light: "amber", outdatedNote: expect.any(String) as string });
    expect(old.scope.looksFor).toHaveLength(5);
    expect(reportOf([], COMPLETE, some)).toMatchObject({ light: "gray", pending: "rules" });
    expect(reportOf([], COMPLETE, some).outdatedNote).toBeUndefined();
    expect(reportOf([TLS], COMPLETE).outdatedNote).toBeUndefined();
  });

  it("agrupa por regla y cuenta los lugares (F2)", () => {
    const report = reportOf([ROOT, ROOT, ROOT, TLS], COMPLETE);
    expect(report).toMatchObject({ problemCount: 1, urgentCount: 0, improvementCount: 1 });
    expect(report.problems.map((problem) => problem.placeCount)).toEqual([1, 3]);
  });

  it("un error es urgente aunque la ficha de su regla diga otra cosa", () => {
    const report = reportOf([ROOT, { ...ROOT, severity: "error" }], COMPLETE);
    expect(report.light).toBe("red");
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]?.level).toBe("urgent");
  });

  it("sin ficha muestra cada mensaje original y no oculta ninguno (F3)", () => {
    const report = reportOf(
      [
        { severity: "warn", ruleId: "otra/regla", message: "uno" },
        { severity: "warn", ruleId: "otra/regla", message: "dos" },
        { severity: "warn", ruleId: "__proto__", message: "tres" },
        { severity: "warn", message: "cuatro" },
      ],
      COMPLETE,
    );
    expect(report.problems.map((problem) => problem.title).toSorted()).toEqual([
      "cuatro",
      "dos",
      "tres",
      "uno",
    ]);
    expect(report.problems.every((problem) => problem.help === undefined)).toBe(true);
    expect(report.light).toBe("amber");
  });

  it("ordena por nivel, seguridad y número de lugares, siempre igual (F6)", () => {
    const data = { severity: "warn", ruleId: "data/django-no-migrations", lens: "data" } as const;
    const env = { severity: "warn", ruleId: "security/env-file" } as const;
    const drafts = [ROOT, data, data, data, env, TLS, TLS, JWT];
    expect(order(drafts)).toEqual(
      [JWT, TLS, env, data, ROOT].map(({ ruleId }) => reportCard(ruleId)?.title),
    );
    expect(order(drafts.toReversed())).toEqual(order(drafts));
  });

  it("cada lugar dice dónde está y en qué vista se ve", () => {
    const location = { repo: "nova-api", path: "src/a.ts", line: 7 };
    expect(reportOf([{ ...TLS, location }], COMPLETE).problems[0]?.places).toEqual([
      {
        nodeId: "redis",
        nodeName: expect.any(String) as string,
        viewId: "nova",
        message: "aviso",
        path: "src/a.ts",
        line: 7,
      },
    ]);
    expect(reportOf([{ ...TLS, nodeId: "nova" }]).problems[0]?.places[0]?.viewId).toBe("root");
  });

  it("acota lo que se envía sin perder los totales", () => {
    const same = reportOf(Array.from({ length: MAX_REPORT_PLACES + 5 }, () => TLS));
    expect(same.problems[0]?.places).toHaveLength(MAX_REPORT_PLACES);
    expect(same.problems[0]?.placeCount).toBe(MAX_REPORT_PLACES + 5);
    const many = reportOf(
      Array.from({ length: MAX_REPORT_PROBLEMS + 5 }, (_, i) => ({
        severity: "warn" as const,
        message: `aviso ${i}`,
      })),
    );
    expect(many.problems).toHaveLength(MAX_REPORT_PROBLEMS);
    expect(many.problemCount).toBe(MAX_REPORT_PROBLEMS + 5);
  });
});
