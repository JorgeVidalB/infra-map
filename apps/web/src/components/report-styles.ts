/** Colores y nombres que comparten el informe y el informe de entrega. El color nunca va solo. */
import type { Light, ProblemLevel } from "@infra-map/graph-schema/problems";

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
