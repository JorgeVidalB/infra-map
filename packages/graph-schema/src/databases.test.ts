import { describe, expect, it } from "vitest";
import { databaseEngines, databaseName, enginesIn, findDatabases } from "./databases.ts";
import type { Node } from "./schema.ts";

const node = (kind: Node["kind"], name: string, ...tech: string[]): Node => ({
  id: name,
  level: 2,
  kind,
  name,
  tech: tech.map((item) => ({ name: item })),
});
const names = (...nodes: Node[]) => {
  const { drawn, guessed } = findDatabases({ nodes });
  return [...drawn.map(({ name }) => name), ...guessed];
};

describe("bases de datos de un proyecto (ADR-070)", () => {
  it("suma las dibujadas y las que usa el código, sin repetir", () => {
    expect(names(node("backend", "api", "Postgres"))).toEqual(["Postgres"]);
    expect(names(node("database", "cache", "Redis"), node("backend", "api", "Postgres"))).toEqual([
      "cache",
      "Postgres",
    ]);
    expect(names(node("database", "PostgreSQL"), node("backend", "api", "Postgres"))).toEqual([
      "PostgreSQL",
    ]);
  });

  it("si una dibujada no dice cuál es, puede ser la del código", () => {
    expect(names(node("database", "db"), node("backend", "api", "Postgres"))).toEqual(["db"]);
  });

  it("dice cuál es si su nombre no lo dice", () => {
    expect(databaseName(node("database", "db", "Postgres"))).toBe("Postgres (db)");
    expect(databaseName(node("database", "PostgreSQL", "Postgres"))).toBe("PostgreSQL");
    expect(databaseName(node("database", "Datos"))).toBe("Datos");
    expect(databaseEngines({ name: "db", tech: ["Postgres"] })).toEqual(["Postgres"]);
    expect(databaseEngines({ name: "Datos", tech: [] })).toEqual(["Datos"]);
  });

  it("reconoce la misma con otro nombre", () => {
    expect(enginesIn(["PostgreSQL 16"])).toEqual(["Postgres"]);
    expect(enginesIn(["Datos"])).toEqual([]);
  });
});
