/**
 * Ejemplos incluidos en la web (tarea 4.1, ADR-021, W3). Se cargan bajo demanda (`import()`), así
 * que no pesan en la carga inicial, y pasan por la misma validación que un archivo del usuario.
 * Son datos propios: el ejemplo del contrato y el grafo de este repo, generado con la CLI.
 */
export interface GraphExample {
  id: string;
  title: string;
  description: string;
  /** Texto del graph.json. */
  load: () => Promise<string>;
}

export const EXAMPLES: readonly GraphExample[] = [
  {
    id: "nova-store",
    title: "Nova Store",
    description: "Ejemplo del contrato: una tienda online con los cuatro niveles del mapa.",
    load: async () =>
      (await import("@infra-map/graph-schema/examples/nova-store.graph.json?raw")).default,
  },
  {
    id: "infra-map",
    title: "Infra Map",
    description:
      "Este mismo repo, analizado con la CLI (pnpm --filter @infra-map/analyzer web-example).",
    load: async () => (await import("../examples/infra-map.graph.json?raw")).default,
  },
];
