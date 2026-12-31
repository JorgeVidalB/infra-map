/**
 * El informe de revisión de un proyecto (ADR-068): junta los avisos del mapa con lo que encontró una persona. Lo
 * arman estas funciones, puras, para que la vista previa de la web y lo que guarda la API sean lo mismo.
 *
 * No lleva código ni el valor de ninguna clave: de cada aviso, solo el archivo y la línea.
 */
import type { Light, Pending, ProblemLevel } from "./problems.ts";

export const RISKS = ["high", "medium", "low"] as const;
export type Risk = (typeof RISKS)[number];
export const EFFORTS = ["small", "medium", "large"] as const;
export type Effort = (typeof EFFORTS)[number];
/** Cuándo conviene arreglarlo, de antes a después. */
export const REVIEW_PRIORITIES = ["now", "soon", "later"] as const;
export type ReviewPriority = (typeof REVIEW_PRIORITIES)[number];

export const MAX_REVIEW_FINDINGS = 150;
/** Avisos del mapa que entran en un informe: dejan sitio a los hallazgos manuales. */
export const MAX_REVIEW_ALERTS = 100;
export const MAX_REVIEW_CHECKS = 30;
/** Lugares de un aviso que se escriben; de los demás, cuántos son. */
export const MAX_REVIEW_PLACES = 5;
export const REVIEW_LINE_MAX = 200;
export const REVIEW_TEXT_MAX = 2000;

export interface ReviewPlace {
  /** Solo si el mapa junta varios repositorios. */
  readonly repo?: string;
  readonly path: string;
  readonly line?: number;
}

/** Un aviso del mapa, con los textos de su ficha para empezar. */
export interface ReviewAlert {
  readonly id: string;
  readonly level: ProblemLevel;
  readonly title: string;
  readonly why: string;
  readonly todo: string;
  readonly places: ReviewPlace[];
  /** Todos, también los que no se escriben. */
  readonly placeCount: number;
}

/** Lo que dice el mapa. */
export interface ReviewMap {
  readonly repository: string | null;
  readonly commitSha: string | null;
  readonly analyzedAt: string;
  readonly analyzerVersion: string;
  readonly alerts: ReviewAlert[];
  /** Los que no caben en el informe. */
  readonly omittedCount: number;
  readonly pending: Pending;
  readonly scriptCount: number;
  /** Los lenguajes que no se analizan a fondo. */
  readonly languages: string[];
  readonly looksFor: string[];
  readonly looksForNote: string;
  readonly notReviewed: string[];
  readonly notReviewedNote: string;
  readonly unanalyzed: string[];
}

/** Un hallazgo del borrador. Puede estar a medias. */
export interface ReviewFinding {
  /** El del aviso del mapa o, si es manual, un UUID. */
  readonly id: string;
  readonly manual: boolean;
  readonly title: string;
  readonly risk: Risk;
  /** Qué puede pasar. */
  readonly why: string;
  /** En un aviso del mapa se suma a sus lugares. */
  readonly evidence: string;
  readonly todo: string;
  /** Lo pone siempre una persona: el mapa no lo sabe. */
  readonly effort: Effort | null;
  readonly priority: ReviewPriority;
  /** Es un aviso falso. Un hallazgo manual no se descarta: se quita. */
  readonly discarded: boolean;
  readonly discardReason: string;
}

/** Algo que se revisó a mano, y hasta dónde. */
export interface ReviewCheck {
  readonly topic: string;
  readonly how: string;
}

export interface ReviewDraft {
  readonly projectName: string;
  readonly conclusion: string;
  readonly findings: ReviewFinding[];
  readonly checked: ReviewCheck[];
}

export interface ReportedFinding {
  readonly id: string;
  readonly manual: boolean;
  readonly title: string;
  readonly risk: Risk;
  readonly why: string;
  readonly evidence: string;
  readonly places: ReviewPlace[];
  readonly placeCount: number;
  readonly todo: string;
  /** Solo falta en la vista previa. */
  readonly effort: Effort | null;
  readonly priority: ReviewPriority;
}

/** El informe, tal como lo lee el cliente. */
export interface ReviewReport extends Omit<
  ReviewMap,
  "alerts" | "pending" | "scriptCount" | "analyzerVersion"
> {
  readonly projectName: string;
  readonly light: Light;
  /** La frase que va junto a la luz. */
  readonly summary: string;
  readonly conclusion: string;
  /** Por prioridad y, dentro de cada una, por riesgo. */
  readonly findings: ReportedFinding[];
  readonly discarded: {
    readonly title: string;
    readonly reason: string;
    /** Qué aviso es y en cuántos lugares estaba, para la entrega. Los informes antiguos no lo llevan. */
    readonly id?: string;
    readonly placeCount?: number;
  }[];
  readonly checked: ReviewCheck[];
}

const RISK_OF: Readonly<Record<ProblemLevel, Risk>> = {
  urgent: "high",
  important: "medium",
  improvement: "low",
};

const PRIORITY_FOR: Readonly<Record<Risk, ReviewPriority>> = {
  high: "now",
  medium: "soon",
  low: "later",
};

/** Cambia el riesgo, y con él la prioridad si sigue siendo la que toca: la que eligió la persona no se toca. */
export function withRisk(finding: ReviewFinding, risk: Risk): ReviewFinding {
  const isDefault = finding.priority === PRIORITY_FOR[finding.risk];
  return { ...finding, risk, ...(isDefault && { priority: PRIORITY_FOR[risk] }) };
}

const fromAlert = ({ id, level, title, why, todo }: ReviewAlert): ReviewFinding => ({
  id,
  manual: false,
  title,
  risk: RISK_OF[level],
  why,
  evidence: "",
  todo,
  effort: null,
  priority: PRIORITY_FOR[RISK_OF[level]],
  discarded: false,
  discardReason: "",
});

/**
 * El borrador al día con el mapa: entran los avisos nuevos y salen los que ya no da, que se devuelven en `gone`. Lo
 * que escribió la persona en los demás se queda.
 */
export function withAlerts(
  draft: ReviewDraft,
  alerts: readonly ReviewAlert[],
): { draft: ReviewDraft; gone: string[] } {
  const current = new Set(alerts.map(({ id }) => id));
  const known = new Set(draft.findings.map(({ id }) => id));
  const kept = draft.findings.filter(({ id, manual }) => manual || current.has(id));
  const added = alerts.filter(({ id }) => !known.has(id)).map(fromAlert);
  return {
    draft: { ...draft, findings: [...added, ...kept] },
    gone: draft.findings
      .filter(({ id, manual }) => !manual && !current.has(id))
      .map(({ title }) => title),
  };
}

const isBlank = (text: string) => text.trim() === "";

/** Lo que falta para cerrar un hallazgo, con las palabras de la pantalla. */
export function missingIn(finding: ReviewFinding): string[] {
  if (finding.discarded) return isBlank(finding.discardReason) ? ["por qué se descarta"] : [];
  return [
    ...(isBlank(finding.title) ? ["título"] : []),
    ...(isBlank(finding.why) ? ["qué puede pasar"] : []),
    ...(finding.manual && isBlank(finding.evidence) ? ["evidencia"] : []),
    ...(isBlank(finding.todo) ? ["qué hacer"] : []),
    ...(finding.effort === null ? ["esfuerzo"] : []),
  ];
}

/** Si se puede cerrar: nada a medias y exactamente los avisos de ese mapa. */
export function isComplete(draft: ReviewDraft, { alerts }: ReviewMap): boolean {
  const { findings, checked, projectName } = draft;
  const ids = new Set(findings.map(({ id }) => id));
  const automatic = findings.filter(({ manual }) => !manual);
  return (
    !isBlank(projectName) &&
    ids.size === findings.length &&
    automatic.length === alerts.length &&
    alerts.every(({ id }) => automatic.some((finding) => finding.id === id)) &&
    findings.every((finding) => missingIn(finding).length === 0) &&
    findings.every(({ manual, discarded }) => !(manual && discarded)) &&
    checked.every(({ topic, how }) => !isBlank(topic) && !isBlank(how))
  );
}

const RISK_TEXTS: Readonly<Record<Risk, string>> = { high: "alto", medium: "medio", low: "bajo" };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const LIST = new Intl.ListFormat("es", { type: "conjunction" });

/** Por qué no puede ser verde, aunque no haya hallazgos de riesgo alto ni medio. */
const PENDING_TEXTS: Readonly<Record<Exclude<Pending, "none">, string>> = {
  code: "Queda código sin analizar, así que no podemos decir que esté bien.",
  unfinished: "El análisis no terminó, así que no podemos decir que esté bien.",
  rules:
    "Al mapa no se le aplicaron todas las reglas de ahora, así que no podemos decir que esté bien.",
  unknown: "El mapa no dice qué partes se revisaron, así que no podemos decir que esté bien.",
};

/** Sin hallazgos no se dice que no haya problemas: se dice qué se revisó (ADR-070). */
function reviewedText(looksFor: readonly string[], checked: readonly ReviewCheck[]): string {
  const parts = [
    ...(looksFor.length > 0 ? [`Con Infra Map se buscó: ${looksFor.join("; ")}.`] : []),
    ...(checked.length > 0
      ? [`A mano se revisó: ${checked.map(({ topic }) => topic).join("; ")}.`]
      : []),
  ];
  if (parts.length === 0) return "Sin hallazgos, pero no consta qué se revisó.";
  return `Sin hallazgos en lo que se revisó. ${parts.join(" ")}`;
}

function foundText(risks: readonly Risk[], reviewed: string): string {
  if (risks.length === 0) return reviewed;
  if (risks.length === 1) return `Encontramos 1 hallazgo, de riesgo ${RISK_TEXTS[risks[0]!]}.`;
  const counts = RISKS.map((risk) => ({
    count: risks.filter((item) => item === risk).length,
    text: `de riesgo ${RISK_TEXTS[risk]}`,
  })).filter(({ count }) => count > 0);
  return counts.length === 1
    ? `Encontramos ${risks.length} hallazgos, todos ${counts[0]!.text}.`
    : `Encontramos ${risks.length} hallazgos: ${LIST.format(counts.map(({ count, text }) => `${count} ${text}`))}.`;
}

/** La luz la pone el riesgo más alto, también de los manuales. Sin alto ni medio, manda lo que falte por analizar. */
function resultOf(
  risks: readonly Risk[],
  { pending, scriptCount, omittedCount, looksFor }: ReviewMap,
  checked: readonly ReviewCheck[],
): { light: Light; summary: string } {
  const found = foundText(risks, reviewedText(looksFor, checked));
  if (risks.includes("high")) return { light: "red", summary: found };
  if (risks.includes("medium")) return { light: "amber", summary: found };
  if (omittedCount > 0) {
    return { light: "gray", summary: `${found} Quedan avisos sin revisar: mira los hallazgos.` };
  }
  if (pending !== "none") return { light: "gray", summary: `${found} ${PENDING_TEXTS[pending]}` };
  const scripts =
    scriptCount === 0
      ? ""
      : ` Falta por analizar ${plural(scriptCount, "script auxiliar", "scripts auxiliares")}.`;
  return { light: "green", summary: `${found}${scripts} No es una garantía de seguridad.` };
}

/** El informe que sale de un borrador. Vale también a medias, para la vista previa. */
export function buildReviewReport(draft: ReviewDraft, map: ReviewMap): ReviewReport {
  const byId = new Map(map.alerts.map((alert) => [alert.id, alert]));
  const findings = draft.findings
    .filter(({ discarded }) => !discarded)
    .map((finding): ReportedFinding => {
      const { id, manual, title, risk, why, evidence, todo, effort, priority } = finding;
      const { places = [], placeCount = 0 } = (manual ? undefined : byId.get(id)) ?? {};
      return {
        id,
        manual,
        title: title.trim(),
        risk,
        why: why.trim(),
        evidence: evidence.trim(),
        places,
        placeCount,
        todo: todo.trim(),
        effort,
        priority,
      };
    })
    .toSorted(
      (a, b) =>
        REVIEW_PRIORITIES.indexOf(a.priority) - REVIEW_PRIORITIES.indexOf(b.priority) ||
        RISKS.indexOf(a.risk) - RISKS.indexOf(b.risk),
    );
  const checked = draft.checked.map(({ topic, how }) => ({ topic: topic.trim(), how: how.trim() }));
  const topics = new Set(checked.map(({ topic }) => topic));
  return {
    projectName: draft.projectName.trim(),
    ...resultOf(
      findings.map(({ risk }) => risk),
      map,
      checked,
    ),
    conclusion: draft.conclusion.trim(),
    findings,
    discarded: draft.findings
      .filter(({ discarded }) => discarded)
      .map(({ id, title, discardReason }) => ({
        title: title.trim(),
        reason: discardReason.trim(),
        id,
        placeCount: byId.get(id)?.placeCount ?? 0,
      })),
    omittedCount: map.omittedCount,
    repository: map.repository,
    commitSha: map.commitSha,
    analyzedAt: map.analyzedAt,
    languages: map.languages,
    looksFor: map.looksFor,
    looksForNote: map.looksForNote,
    checked,
    notReviewed: map.notReviewed.filter((topic) => !topics.has(topic)),
    notReviewedNote: map.notReviewedNote,
    unanalyzed: map.unanalyzed,
  };
}
