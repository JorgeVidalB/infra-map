/**
 * Qué es un proyecto, para su pantalla Resumen (ADR-069): sus aplicaciones, bases de datos y servicios. Se calcula en
 * el worker al cargar el grafo; solo viajan unos pocos nombres y el total.
 */
import type { Graph, Node } from "@infra-map/graph-schema";

/** Nombres de cada grupo que llegan al hilo principal. */
export const OVERVIEW_MAX = 8;

export interface NameList {
  /** Como mucho `OVERVIEW_MAX`, en el orden del mapa. */
  names: string[];
  total: number;
}

export interface OverviewData {
  apps: NameList;
  databases: NameList;
  /** Nubes y servicios de terceros. */
  services: NameList;
}

function namesOf(nodes: readonly Node[], kinds: readonly Node["kind"][]): NameList {
  const names = nodes.filter(({ kind }) => kinds.includes(kind)).map(({ name }) => name);
  return { names: names.slice(0, OVERVIEW_MAX), total: names.length };
}

export function buildOverview({ nodes }: Pick<Graph, "nodes">): OverviewData {
  // Más abajo están los módulos y las tablas: detalle que no cabe en un resumen.
  const main = nodes.filter(({ level }) => level <= 2);
  return {
    apps: namesOf(main, ["frontend", "backend"]),
    databases: namesOf(main, ["database"]),
    services: namesOf(main, ["cloud", "external"]),
  };
}
