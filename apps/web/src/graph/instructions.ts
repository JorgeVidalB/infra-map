/**
 * Un problema del informe como texto suelto (ADR-061, A9), para mandárselo a quien programa. Los
 * mensajes y las rutas vienen de un archivo no confiable: cada uno queda en una sola línea.
 */
import type { ReportPlace, ReportProblem } from "./report.ts";

export function placeText({ path, line }: ReportPlace): string | undefined {
  if (path === undefined) return undefined;
  return line === undefined ? path : `${path}:${line}`;
}

/** Sin saltos de línea ni símbolos invisibles. */
export const oneLine = (text: string) => text.replaceAll(/[\p{C}\s]+/gu, " ").trim();

const describe = (place: ReportPlace) =>
  `- ${oneLine(placeText(place) ?? place.nodeName)}: ${oneLine(place.message)}`;

export function instructions({ title, help, places, placeCount }: ReportProblem): string {
  return [
    `Hay que arreglar: ${oneLine(title)}`,
    ...(help === undefined
      ? []
      : [
          "",
          `Por qué importa: ${help.why}`,
          "",
          "Cómo se arregla:",
          ...help.steps.map((step, i) => `${i + 1}. ${step}`),
        ]),
    "",
    `Dónde está (${placeCount}):`,
    ...places.map(describe),
    ...(placeCount > places.length ? [`- Y ${placeCount - places.length} lugares más.`] : []),
    "",
    "Aviso del informe de Infra Map.",
  ].join("\n");
}
