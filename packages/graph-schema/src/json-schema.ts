import { Graph } from "./schema.ts";

/** Serializa el esquema como JSON Schema 2020-12, con formato estable para versionarlo. */
export function toJsonSchema(): string {
  const schema = { $schema: "https://json-schema.org/draft/2020-12/schema", ...Graph };
  return `${JSON.stringify(schema, null, 2)}\n`;
}
