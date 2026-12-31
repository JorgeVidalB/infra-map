/**
 * Dónde guarda los datos un proyecto: las bases de datos dibujadas en el mapa y las que se deducen de las tecnologías
 * que usa el código. Lo comparten la pantalla Resumen y el informe de entrega, para que digan lo mismo (ADR-070).
 */
import type { Graph, Node } from "./schema.ts";

/** Bases de datos del catálogo de tecnologías: el código las usa, pero el mapa no siempre las dibuja. */
const DATABASE_TECH = [
  "Apache Cassandra",
  "Apache CouchDB",
  "ClickHouse",
  "CockroachDB",
  "Couchbase",
  "MariaDB",
  "MongoDB",
  "MS SQL",
  "Mysql",
  "Neo4j",
  "NeonDB",
  "Percona",
  "PlanetScale",
  "Postgres",
  "Redis",
  "SQLite",
  "SurrealDB",
  "TiDB",
  "TimescaleDB",
  "Turso",
  "Valkey",
] as const;

const plain = (text: string) => text.toLowerCase().replaceAll(/[^a-z0-9]/g, "");
const ENGINES = DATABASE_TECH.map((name) => ({ name, key: plain(name) }));

/** Qué bases de datos nombran unos textos: «PostgreSQL 16» y «postgres» son la misma. */
export function enginesIn(texts: readonly string[]): string[] {
  const keys = texts.map(plain);
  return ENGINES.filter(({ key }) => keys.some((text) => text.includes(key))).map(
    ({ name }) => name,
  );
}

const enginesOf = ({ name, tech = [] }: Node) => enginesIn([name, ...tech.map((t) => t.name)]);

/** Qué bases de datos son, sin el nombre que tengan en el proyecto: «Postgres», no «db». Si no se sabe, su nombre. */
export function databaseEngines({
  name,
  tech,
}: {
  name: string;
  tech: readonly string[];
}): string[] {
  const engines = enginesIn([name, ...tech]);
  return engines.length > 0 ? engines : [name];
}

/** Su nombre y, si no lo dice, cuál es: «Postgres (db)». */
export function databaseName(node: Node): string {
  const engine = enginesIn([node.name]).length > 0 ? undefined : enginesOf(node)[0];
  return engine === undefined ? node.name : `${engine} (${node.name})`;
}

export interface Databases {
  readonly drawn: Node[];
  /** Las que usa el código y el mapa no dibuja. */
  readonly guessed: string[];
}

export function findDatabases({ nodes }: Pick<Graph, "nodes">): Databases {
  const drawn = nodes.filter(({ level, kind }) => level <= 2 && kind === "database");
  const known = drawn.map(enginesOf);
  // Una dibujada sin decir cuál es puede ser justo la que usa el código: no se cuenta dos veces.
  if (known.some((engines) => engines.length === 0)) return { drawn, guessed: [] };
  const names = new Set(nodes.flatMap(({ tech = [] }) => tech.map((item) => item.name)));
  const seen = new Set(known.flat());
  return {
    drawn,
    guessed: DATABASE_TECH.filter((name) => names.has(name) && !seen.has(name)).toSorted(),
  };
}
