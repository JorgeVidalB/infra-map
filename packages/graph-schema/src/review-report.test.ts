import { describe, expect, it } from "vitest";

import {
  buildReviewReport,
  isComplete,
  missingIn,
  type ReviewAlert,
  type ReviewDraft,
  type ReviewFinding,
  type ReviewMap,
  withAlerts,
  withRisk,
} from "./review-report.ts";

const alert = (id: string, level: ReviewAlert["level"] = "important"): ReviewAlert => ({
  id,
  level,
  title: `Aviso ${id}`,
  why: "Qué puede pasar.",
  todo: "Qué hacer.",
  places: [{ path: "api/auth.go", line: 18 }],
  placeCount: 1,
});

const map = (changes: Partial<ReviewMap> = {}): ReviewMap => ({
  repository: null,
  commitSha: null,
  analyzedAt: "2026-12-30T10:00:00Z",
  analyzerVersion: "0.5.0",
  alerts: [],
  omittedCount: 0,
  pending: "none",
  scriptCount: 0,
  languages: [],
  looksFor: ["Claves"],
  looksForNote: "Nota.",
  notReviewed: ["Dependencias con fallos conocidos", "Inyección SQL"],
  notReviewedNote: "Nota.",
  unanalyzed: [],
  ...changes,
});

const manual = (changes: Partial<ReviewFinding> = {}): ReviewFinding => ({
  id: "manual",
  manual: true,
  title: "Pedidos a la vista",
  risk: "high",
  why: "Se ven datos de otros.",
  evidence: "Probado con dos cuentas.",
  todo: "Comprobar el dueño.",
  effort: "medium",
  priority: "now",
  discarded: false,
  discardReason: "",
  ...changes,
});

const draft = (changes: Partial<ReviewDraft> = {}): ReviewDraft => ({
  projectName: "Tienda",
  conclusion: "",
  findings: [],
  checked: [],
  ...changes,
});

describe("withAlerts", () => {
  it("rellena los avisos nuevos, sin inventar el esfuerzo", () => {
    const { findings } = withAlerts(draft(), [
      alert("a", "urgent"),
      alert("b", "improvement"),
    ]).draft;
    expect(findings).toMatchObject([
      { id: "a", manual: false, risk: "high", priority: "now", effort: null },
      { id: "b", risk: "low", priority: "later", effort: null },
    ]);
  });

  it("respeta lo escrito y saca lo que el mapa ya no da, nunca lo manual", () => {
    const edited = manual({ id: "a", manual: false, title: "Con mis palabras" });
    const old = manual({ id: "viejo", manual: false, title: "Ya arreglado" });
    const result = withAlerts(draft({ findings: [edited, old, manual()] }), [
      alert("a"),
      alert("b"),
    ]);
    expect(result.draft.findings.map(({ id }) => id)).toStrictEqual(["b", "a", "manual"]);
    expect(result.draft.findings[1]).toStrictEqual(edited);
    expect(result.gone).toStrictEqual(["Ya arreglado"]);
  });
});

describe("isComplete", () => {
  it("dice qué falta en cada hallazgo", () => {
    expect(missingIn(manual())).toStrictEqual([]);
    expect(missingIn(manual({ evidence: " ", effort: null }))).toStrictEqual([
      "evidencia",
      "esfuerzo",
    ]);
    // La evidencia de un aviso del mapa son sus lugares.
    expect(missingIn(manual({ manual: false, evidence: "" }))).toStrictEqual([]);
    expect(missingIn(manual({ discarded: true, effort: null }))).toStrictEqual([
      "por qué se descarta",
    ]);
  });

  it.each([
    ["un aviso sin mirar", draft(), [alert("a")]],
    ["un aviso que no es del mapa", draft({ findings: [manual({ manual: false })] }), []],
    ["dos iguales", draft({ findings: [manual(), manual()] }), []],
    [
      "un hallazgo manual descartado",
      draft({ findings: [manual({ discarded: true, discardReason: "No" })] }),
      [],
    ],
    ["un repaso sin decir cómo", draft({ checked: [{ topic: "Permisos", how: "" }] }), []],
    ["un proyecto sin nombre", draft({ projectName: " " }), []],
  ])("no vale con %s", (_name, content, alerts) => {
    expect(isComplete(content, map({ alerts }))).toBe(false);
  });

  it("vale con todo rellenado", () => {
    const content = draft({ findings: [manual({ id: "a", manual: false }), manual()] });
    expect(isComplete(content, map({ alerts: [alert("a")] }))).toBe(true);
  });
});

describe("buildReviewReport", () => {
  it("ordena por prioridad y riesgo, y pone los lugares del mapa", () => {
    const later = manual({ id: "a", manual: false, risk: "low", priority: "later" });
    const medium = manual({ id: "m", risk: "medium" });
    const report = buildReviewReport(
      draft({ findings: [later, medium, manual()] }),
      map({ alerts: [alert("a")] }),
    );
    expect(report.findings.map(({ id }) => id)).toStrictEqual(["manual", "m", "a"]);
    expect(report.findings[2]).toMatchObject({ places: [{ path: "api/auth.go" }], placeCount: 1 });
    expect(report.findings[0]).toMatchObject({ places: [], placeCount: 0 });
    expect(report).toMatchObject({
      light: "red",
      summary: "Encontramos 3 hallazgos: 1 de riesgo alto, 1 de riesgo medio y 1 de riesgo bajo.",
    });
  });

  it.each([
    ["medium", "amber", "Encontramos 1 hallazgo, de riesgo medio."],
    ["low", "green", "Encontramos 1 hallazgo, de riesgo bajo. No es una garantía de seguridad."],
  ] as const)("con un riesgo %s la luz es %s", (risk, light, summary) => {
    const report = buildReviewReport(draft({ findings: [manual({ risk })] }), map());
    expect(report).toMatchObject({ light, summary });
  });

  it("nunca es verde si falta código por analizar o quedan avisos fuera", () => {
    expect(buildReviewReport(draft(), map({ pending: "code" }))).toMatchObject({
      light: "gray",
      summary:
        "Sin hallazgos en lo que se revisó. Con Infra Map se buscó: Claves. Queda código sin analizar, así que no podemos decir que esté bien.",
    });
    expect(buildReviewReport(draft(), map({ omittedCount: 1 })).light).toBe("gray");
  });

  it("sin hallazgos dice qué se revisó, no que no haya problemas (ADR-070)", () => {
    const checked = [{ topic: "Permisos", how: "Con dos cuentas." }];
    expect(buildReviewReport(draft({ checked }), map()).summary).toBe(
      "Sin hallazgos en lo que se revisó. Con Infra Map se buscó: Claves. A mano se revisó: Permisos. No es una garantía de seguridad.",
    );
    expect(buildReviewReport(draft(), map({ looksFor: [], pending: "rules" }))).toMatchObject({
      light: "gray",
      summary: expect.stringMatching(/^Sin hallazgos, pero no consta qué se revisó\./) as string,
    });
  });

  it("un aviso descartado no cuenta para la luz, pero sale con su motivo", () => {
    const wrong = manual({
      id: "a",
      manual: false,
      discarded: true,
      discardReason: "Es un ejemplo.",
    });
    const report = buildReviewReport(
      draft({ findings: [wrong] }),
      map({ alerts: [alert("a")], scriptCount: 2 }),
    );
    expect(report).toMatchObject({
      light: "green",
      findings: [],
      discarded: [
        {
          id: expect.any(String),
          title: "Pedidos a la vista",
          reason: "Es un ejemplo.",
          placeCount: expect.any(Number),
        },
      ],
    });
    expect(report.summary).toContain("Falta por analizar 2 scripts auxiliares.");
  });

  it("lo revisado a mano deja de estar en lo que no se revisó", () => {
    const checked = [{ topic: "Dependencias con fallos conocidos", how: "Con OSV-Scanner." }];
    const report = buildReviewReport(draft({ checked }), map());
    expect(report.notReviewed).toStrictEqual(["Inyección SQL"]);
    expect(report.checked).toStrictEqual(checked);
  });
});

describe("la prioridad según el riesgo", () => {
  it("un riesgo alto empieza en «Ahora», sin tocar la que eligió la persona", () => {
    const finding = manual({ risk: "medium", priority: "soon" });
    expect(withRisk(finding, "high")).toMatchObject({ risk: "high", priority: "now" });
    expect(withRisk(withRisk(finding, "high"), "low").priority).toBe("later");
    const chosen = manual({ risk: "medium", priority: "later" });
    expect(withRisk(chosen, "high")).toMatchObject({ risk: "high", priority: "later" });
  });
});
