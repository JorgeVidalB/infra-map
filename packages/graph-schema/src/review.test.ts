import { describe, expect, it } from "vitest";
import { deliveryReview, quietTitle, type DeliveryReviewInput } from "./review.ts";

const title = (more: Partial<Parameters<typeof quietTitle>[0]> = {}) =>
  quietTitle({ pending: "none", scriptCount: 0, improvementCount: 0, ...more });
const review = (more: Partial<DeliveryReviewInput> = {}) =>
  deliveryReview({
    light: "green",
    problemCount: 0,
    urgentCount: 0,
    improvementCount: 0,
    coverage: { complete: true, languages: [], fileCount: 0, scriptCount: 0 },
    ...more,
  });

describe("lo que dice el informe de la revisión (ADR-067)", () => {
  it("el título sin avisos dice sus límites", () => {
    expect(title()).toBe("Sin avisos con las reglas actuales");
    expect(title({ improvementCount: 1 })).toBe("Sin avisos importantes con las reglas actuales");
    expect(title({ scriptCount: 2 })).toBe(
      "Sin avisos con las reglas actuales · 2 scripts sin analizar",
    );
    expect(title({ scriptCount: 1 })).toMatch(/ · 1 script sin analizar$/);
    expect(title({ pending: "code" })).toBe("Sin avisos, pero queda código sin analizar");
    expect(title({ pending: "unfinished" })).toBe("Sin avisos, pero el análisis no terminó");
    expect(title({ pending: "unknown" })).toBe("Sin avisos, pero no sabemos qué se revisó");
  });

  it("la entrega dice lo mismo, y qué falta por analizar", () => {
    expect(review().summary).toBe(
      "Sin avisos con las reglas actuales. No es una garantía de seguridad.",
    );
    expect(review().unanalyzed).toEqual([]);
    const coverage = { complete: true, languages: ["Shell"], fileCount: 0, scriptCount: 2 };
    expect(review({ coverage }).summary).toContain("· 2 scripts sin analizar.");
    expect(review({ coverage }).unanalyzed).toEqual(["2 scripts auxiliares (.sh) sin analizar."]);
    const gray = { light: "gray" } as const;
    expect(review(gray).summary).toBe("Sin avisos, pero falta código por analizar.");
    expect(review({ ...gray, coverage: { ...coverage, complete: false } }).summary).toBe(
      "Sin avisos, pero el análisis no terminó.",
    );
    expect(review({ ...gray, coverage: undefined }).unanalyzed).toHaveLength(1);
    expect(review({ light: "red", problemCount: 2, urgentCount: 1 }).summary).toBe(
      "Hay 2 problemas sin resolver, 1 urgente.",
    );
  });
});
