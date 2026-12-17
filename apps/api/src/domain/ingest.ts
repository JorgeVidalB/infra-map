import { createHash } from "node:crypto";

import { parseGraphJson, type ValidationIssue } from "@infra-map/graph-schema";

// Entrada de un graph.json (ADR-033, B4): se valida con el mismo validador que usa la web. Los
// mensajes del validador no citan el contenido (ADR-009).

export interface IngestedGraph {
  readonly value: Record<string, unknown>;
  readonly schemaVersion: string;
  readonly sizeBytes: number;
  // SHA-256 de los bytes recibidos: detecta una subida repetida.
  readonly sha256: string;
  readonly repositories: string[];
}

export type IngestResult =
  | { readonly ok: true; readonly graph: IngestedGraph }
  | { readonly ok: false; readonly issues: ValidationIssue[] };

export function ingestGraph(text: string, maxBytes: number): IngestResult {
  const result = parseGraphJson(text, { maxBytes });
  if (!result.ok) return { ok: false, issues: result.errors };
  const { graph } = result;
  return {
    ok: true,
    graph: {
      value: graph as unknown as Record<string, unknown>,
      schemaVersion: graph.schemaVersion,
      sizeBytes: Buffer.byteLength(text, "utf8"),
      sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      repositories: [...new Set(graph.analysis.sources.map((source) => source.name))],
    },
  };
}
