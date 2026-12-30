/** Colores y nombres que comparten el informe y el informe de entrega. El color nunca va solo. */
import type { Light, ProblemLevel } from "@infra-map/graph-schema/problems";
import type { Effort, ReviewPriority, Risk } from "@infra-map/graph-schema/review-report";

export const LIGHT_STYLES: Readonly<Record<Light, { box: string; dot: string }>> = {
  red: { box: "border-err/40 bg-err-soft", dot: "bg-err" },
  amber: { box: "border-warn/40 bg-warn-soft", dot: "bg-warn" },
  green: { box: "border-ok/40 bg-ok-soft", dot: "bg-ok" },
  gray: { box: "border-line bg-sunken", dot: "bg-muted" },
};

export const LEVEL_LABELS: Readonly<Record<ProblemLevel, string>> = {
  urgent: "Urgente",
  important: "Importante",
  improvement: "Mejora",
};

export const LEVEL_STYLES: Readonly<Record<ProblemLevel, string>> = {
  urgent: "bg-err-soft text-err",
  important: "bg-warn-soft text-warn",
  improvement: "bg-sunken text-muted",
};

// Informe de revisión (ADR-068).
export const RISK_LABELS: Readonly<Record<Risk, string>> = {
  high: "Alto",
  medium: "Medio",
  low: "Bajo",
};
export const RISK_STYLES: Readonly<Record<Risk, string>> = {
  high: LEVEL_STYLES.urgent,
  medium: LEVEL_STYLES.important,
  low: LEVEL_STYLES.improvement,
};
export const PRIORITY_LABELS: Readonly<Record<ReviewPriority, string>> = {
  now: "Ahora",
  soon: "Pronto",
  later: "Más adelante",
};
export const PRIORITY_STYLES: Readonly<Record<ReviewPriority, string>> = {
  now: LEVEL_STYLES.urgent,
  soon: LEVEL_STYLES.important,
  later: LEVEL_STYLES.improvement,
};
export const EFFORT_LABELS: Readonly<Record<Effort, string>> = {
  small: "Pequeño",
  medium: "Mediano",
  large: "Grande",
};
export const EFFORT_NOTES: Readonly<Record<Effort, string>> = {
  small: "hasta medio día",
  medium: "de uno a tres días",
  large: "más de tres días",
};
