import { createHash } from "node:crypto";

import type { Finding } from "@infra-map/graph-schema";
import type { Problem } from "@infra-map/graph-schema/problems";
import { reportCard } from "@infra-map/graph-schema/report-cards";
import { REVIEW_LINE_MAX, type ReviewPlace } from "@infra-map/graph-schema/review-report";

// Un aviso del mapa, como lo nombran el informe de revisión y la entrega: así se reconoce el mismo en los dos.

/** El id de un aviso en una revisión. La clave de un problema puede llevar un mensaje entero. */
export const alertId = (key: string): string => createHash("sha256").update(key).digest("hex");

/** Un mensaje sin ficha, listo para un campo de una línea. */
const oneLine = (text: string) =>
  text
    .replaceAll(/[\p{C}\s]+/gu, " ")
    .trim()
    .slice(0, REVIEW_LINE_MAX);

export function alertTitle({ findings }: Problem): string {
  const { ruleId, message } = findings[0];
  return oneLine(reportCard(ruleId)?.title ?? message);
}

/** Los lugares distintos de un aviso: el archivo y la línea, nunca el código. */
export function placesOf(findings: readonly Finding[], hasManyRepos: boolean): ReviewPlace[] {
  const places = new Map<string, ReviewPlace>();
  for (const { location } of findings) {
    if (location === undefined) continue;
    const { repo, path, line } = location;
    places.set(JSON.stringify([repo, path, line ?? null]), {
      ...(hasManyRepos ? { repo } : {}),
      path,
      ...(line === undefined ? {} : { line }),
    });
  }
  return [...places.values()];
}
