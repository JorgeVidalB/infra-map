import { createHash } from "node:crypto";

import { type Graph, parseGraphJson, type ValidationIssue } from "@infra-map/graph-schema";
import {
  findProblems,
  type HealthSummary,
  summarizeProblems,
} from "@infra-map/graph-schema/problems";

// Entrada de un graph.json (ADR-033, B4): se valida con el mismo validador que usa la web. Los
// mensajes del validador no citan el contenido (ADR-009).

export interface IngestedGraph {
  readonly value: Graph;
  readonly schemaVersion: string;
  readonly analyzerVersion: string;
  readonly rules: string[] | undefined;
  readonly sizeBytes: number;
  // SHA-256 de los bytes recibidos: detecta una subida repetida.
  readonly sha256: string;
  readonly repositories: string[];
  /** La misma luz que da el informe de la web (ADR-064, T9). */
  readonly health: Pick<HealthSummary, "light" | "problemCount" | "urgentCount">;
}

export type IngestResult =
  | { readonly ok: true; readonly graph: IngestedGraph }
  | { readonly ok: false; readonly issues: ValidationIssue[] };

export function ingestGraph(text: string, maxBytes: number): IngestResult {
  const result = parseGraphJson(text, { maxBytes });
  if (!result.ok) return { ok: false, issues: result.errors };
  const { graph } = result;
  const { light, problemCount, urgentCount } = summarizeProblems(
    findProblems(graph.findings),
    graph.coverage,
    graph.analysis.rules,
  );
  return {
    ok: true,
    graph: {
      value: graph,
      schemaVersion: graph.schemaVersion,
      analyzerVersion: graph.analysis.generator.version,
      rules: graph.analysis.rules,
      sizeBytes: Buffer.byteLength(text, "utf8"),
      sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      repositories: [...new Set(graph.analysis.sources.map((source) => source.name))],
      health: { light, problemCount, urgentCount },
    },
  };
}
