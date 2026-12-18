import { describe, expect, it } from "vitest";
import {
  applySql,
  emptySchema,
  isSqlMigrationPath,
  MAX_SQL_STATEMENTS,
  naturalCompare,
  sqlTool,
  stripSql,
  tableName,
} from "./sql.ts";

function schemaOf(text: string) {
  const schema = emptySchema();
  const truncated = applySql(schema, text, "m.sql");
  return {
    tables: [...schema.tables.keys()].toSorted(),
    relations: [...schema.relations],
    truncated,
  };
}

describe("migraciones .sql (6A.4, ADR-042)", () => {
  it("reconoce migraciones por carpeta o por nombre numerado", () => {
    expect(
      [
        "api/db/migrations_embed/x.sql",
        "db/migrate/a.sql",
        "schema/init.sql",
        "drizzle/0000_init.sql",
        "sql/V1_2__add.sql",
        "sql/R__views.sql",
        "scripts/consulta.sql",
        "migrations/x.py",
      ].map((p) => isSqlMigrationPath(p)),
    ).toEqual([true, true, true, true, true, true, false, false]);
    expect(sqlTool("m/0001_a.up.sql", undefined)).toBe("sql-updown");
    expect(sqlTool("m/V1__a.sql", undefined)).toBe("flyway");
    expect(sqlTool("m/1_a.sql", "goose")).toBe("goose");
  });

  it("borra comentarios y cadenas, conserva líneas e identificadores entre comillas", () => {
    const text = "a -- b\n/* c /* d */ e */'f''g' \"h;i\" $t$ j; $t$ k";
    const stripped = stripSql(text);
    expect(stripped).toHaveLength(text.length);
    expect(stripped.replace(/\s+/g, " ")).toBe('a "h;i" k');
  });

  it("descarta nombres que no son identificadores y quita el esquema", () => {
    expect(tableName('public."User"')).toEqual({ key: "User", name: "User" });
    expect(tableName("App.Users")).toEqual({ key: "users", name: "Users" });
    expect(tableName('"con espacio"')).toBeUndefined();
  });

  it("aplica create, alter, drop en lista, rename table y temporales", () => {
    expect(
      schemaOf(
        [
          "CREATE TABLE a (id int); CREATE TABLE b (a_id int); CREATE TEMP TABLE t (x int);",
          "ALTER TABLE ONLY b ADD CONSTRAINT fk FOREIGN KEY (a_id) REFERENCES public.a (id);",
          "CREATE TABLE c (id int); DROP TABLE IF EXISTS c, zz;",
          "RENAME TABLE b TO b2;",
        ].join("\n"),
      ),
    ).toEqual({ tables: ["a", "b2"], relations: ["b2\0a"], truncated: false });
  });

  it("para en el tope de sentencias", () => {
    expect(schemaOf("SELECT 1;".repeat(MAX_SQL_STATEMENTS + 1)).truncated).toBe(true);
  });

  it("ordena por números (V2 antes que V10)", () => {
    expect(["V10__a.sql", "V2__b.sql", "V1__c.sql"].toSorted(naturalCompare)).toEqual([
      "V1__c.sql",
      "V2__b.sql",
      "V10__a.sql",
    ]);
  });
});
