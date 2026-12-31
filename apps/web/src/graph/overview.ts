/**
 * Qué es un proyecto, para su pantalla Resumen (ADR-069): sus partes, separadas como las cuenta quien programa. Se
 * calcula en el worker al cargar el grafo; solo viajan unos pocos nombres y el total.
 */
import type { Graph, Node } from "@infra-map/graph-schema";
import { databaseName, findDatabases } from "@infra-map/graph-schema/databases";

/** Nombres de cada grupo que llegan al hilo principal. */
export const OVERVIEW_MAX = 8;

export interface NameList {
  /** Como mucho `OVERVIEW_MAX`, en el orden del mapa. */
  names: string[];
  total: number;
}

export interface OverviewData {
  frontend: NameList;
  backend: NameList;
  /** Las del mapa y las que usa el código, como en el informe de entrega (ADR-070). */
  databases: NameList;
  /** Tablas del mapa: sin ninguna base de datos con nombre, dicen que hay una. */
  tableCount: number;
  cloud: NameList;
  /** Servicios de terceros. */
  services: NameList;
}

const listOf = (names: readonly string[]): NameList => ({
  names: names.slice(0, OVERVIEW_MAX),
  total: names.length,
});

export function buildOverview(graph: Pick<Graph, "nodes">): OverviewData {
  // Más abajo están los módulos y las tablas: detalle que no cabe en un resumen.
  const main = graph.nodes.filter(({ level }) => level <= 2);
  const namesOf = (kind: Node["kind"]) =>
    listOf(main.filter((node) => node.kind === kind).map(({ name }) => name));
  const { drawn, guessed } = findDatabases(graph);
  return {
    frontend: namesOf("frontend"),
    backend: namesOf("backend"),
    databases: listOf([...drawn.map(databaseName), ...guessed]),
    tableCount: graph.nodes.filter(({ kind }) => kind === "table").length,
    cloud: namesOf("cloud"),
    services: namesOf("external"),
  };
}
