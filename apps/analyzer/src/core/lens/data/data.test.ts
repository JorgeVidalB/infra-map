import { validateGraph, type Graph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import { createDataLens } from "./data.ts";
import { MAX_TABLES_PER_NODE } from "./rules.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-16T12:00:00Z");

async function run(files: Record<string, string>) {
  repo = await makeRepo(files);
  const result = await analyze(repo.root, { now, name: "demo", lenses: [createDataLens()] });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
}

/** `nodo regla@ruta:línea severidad · mensaje` de cada hallazgo de datos, ordenados. */
function summary(graph: Graph): string[] {
  return graph.findings
    .filter((f) => f.lens === "data")
    .map((f) => {
      const where = f.location ? `@${f.location.path}:${f.location.line ?? ""}` : "";
      return `${f.nodeId} ${f.ruleId ?? ""}${where} ${f.severity} · ${f.message}`;
    })
    .toSorted();
}

function tables(graph: Graph): string[] {
  return graph.nodes
    .filter((n) => n.kind === "table")
    .map((n) => `${n.id} ${n.name} ← ${n.parentId ?? "-"}`)
    .toSorted();
}

function relations(graph: Graph): string[] {
  return graph.edges
    .filter((e) => e.kind === "fk")
    .map((e) => `${e.from} → ${e.to}`)
    .toSorted();
}

const lines = (...rows: string[]) => `${rows.join("\n")}\n`;

const DJANGO = {
  "shop/pyproject.toml": '[project]\nname = "shop"\ndependencies = ["django>=5"]\n',
  "shop/orders/models.py": lines(
    "from django.db import models",
    "from django.conf import settings",
    "",
    "class Timestamped(models.Model):",
    "    created = models.DateTimeField()",
    "    class Meta:",
    "        abstract = True",
    "",
    "class Customer(Timestamped):",
    "    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)",
    "",
    "class Order(Timestamped):",
    "    customer = models.ForeignKey(Customer, on_delete=models.CASCADE)",
    '    parent = models.ForeignKey("self", null=True, on_delete=models.SET_NULL)',
    '    product = models.ForeignKey("catalog.Product", on_delete=models.PROTECT)',
    "",
    "class NotAModel:",
    "    pass",
  ),
  "shop/orders/migrations/0001_initial.py": "from django.db import migrations\n",
  "shop/orders/migrations/0002_sql.py": lines(
    "from django.db import migrations",
    "operations = [",
    '    migrations.RunSQL("UPDATE x SET y = 1"),',
    "]",
  ),
  "shop/catalog/models/__init__.py": "",
  "shop/catalog/models/product.py": lines(
    "from django.db.models import Model, CharField",
    "class Product(Model):",
    "    name = CharField(max_length=10)",
  ),
};

describe("lente de datos (tarea 5.5, ADR-031)", () => {
  it("Django: modelos como tablas, relaciones resueltas, migraciones y avisos", async () => {
    const { graph } = await run(DJANGO);
    expect(tables(graph)).toEqual([
      "table:shop/catalog.Product Product ← app:shop",
      "table:shop/orders.Customer Customer ← app:shop",
      "table:shop/orders.Order Order ← app:shop",
    ]);
    expect(relations(graph)).toEqual([
      "table:shop/orders.Order → table:shop/catalog.Product",
      "table:shop/orders.Order → table:shop/orders.Customer",
    ]);
    expect(summary(graph)).toEqual([
      "app:shop data/django-no-migrations@shop/catalog/models/product.py: warn · App de Django con modelos y sin carpeta migrations/",
      "app:shop data/django-runsql@shop/orders/migrations/0002_sql.py:3 warn · 1 migración con SQL a mano (RunSQL): revise que sean reversibles y portables",
      "app:shop data/migrations-django ok · Migraciones de Django: 2 en 1 app",
      "app:shop data/orm ok · ORM: Django ORM",
      "app:shop data/tables-django ok · Django: 3 modelos",
      "table:shop/catalog.Product data/table-django@shop/catalog/models/product.py:2 ok · Modelo de Django",
      "table:shop/orders.Customer data/table-django@shop/orders/models.py:9 ok · Modelo de Django",
      "table:shop/orders.Order data/table-django@shop/orders/models.py:12 ok · Modelo de Django",
    ]);
  });

  it("SQLAlchemy y SQLModel: __tablename__, table=True, ForeignKey, foreign_key y relationship", async () => {
    const { graph } = await run({
      "api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["sqlmodel", "alembic"]\n',
      "api/app/models.py": lines(
        "from sqlmodel import Field, Relationship, SQLModel",
        "from sqlalchemy import Column, ForeignKey, Integer",
        "from sqlalchemy.orm import relationship",
        "",
        "class UserBase(SQLModel):",
        "    email: str",
        "",
        "class User(UserBase, table=True):",
        "    id: int = Field(primary_key=True)",
        "",
        "class Item(SQLModel, table=True):",
        '    owner_id: int = Field(foreign_key="user.id")',
        "",
        "class Tag(Base):",
        '    __tablename__ = "tags"',
        '    item_id = Column(Integer, ForeignKey("item.id"))',
        '    owner = relationship("User")',
      ),
      "api/alembic/env.py": "",
      "api/alembic/versions/1a2b_init.py": "",
      "api/alembic/versions/3c4d_items.py": "",
      "api/other/versions/x.py": "",
    });
    expect(tables(graph)).toEqual([
      "table:app:api:item item ← app:api",
      "table:app:api:tags tags ← app:api",
      "table:app:api:user user ← app:api",
    ]);
    expect(relations(graph)).toEqual([
      "table:app:api:item → table:app:api:user",
      "table:app:api:tags → table:app:api:item",
      "table:app:api:tags → table:app:api:user",
    ]);
    expect(summary(graph).filter((s) => !s.startsWith("table:"))).toEqual([
      "app:api data/migrations-alembic ok · Migraciones de Alembic: 2",
      "app:api data/orm ok · ORM: SQLModel",
      "app:api data/tables-sqlalchemy ok · SQLAlchemy: 3 tablas",
    ]);
  });

  it("Drizzle: pgTable con references, Prisma contado y migraciones de Drizzle", async () => {
    const { graph } = await run({
      "packages/db/package.json":
        '{"name":"db","dependencies":{"drizzle-orm":"0.40.0","@prisma/client":"6.0.0"}}',
      "packages/db/src/schema.ts": lines(
        'import { pgTable, integer, text } from "drizzle-orm/pg-core";',
        'export const users = pgTable("users", { id: integer("id").primaryKey() });',
        'export const posts = pgTable("posts", {',
        '  authorId: integer("author_id").references(() => users.id),',
        "});",
        "const raro = pgTable(`tabla_${x}`, {});",
      ),
      "packages/db/prisma/schema.prisma": lines(
        "model User {",
        "  id Int @id",
        "}",
        "model Post {",
        "  id Int @id",
        "}",
      ),
      "packages/db/prisma/migrations/20260101_init/migration.sql": "",
      "packages/db/drizzle/0000_init.sql": "",
      "packages/db/drizzle/meta/_journal.json": "{}",
    });
    expect(tables(graph)).toEqual([
      "table:app:packages/db:posts posts ← app:packages/db",
      "table:app:packages/db:users users ← app:packages/db",
    ]);
    expect(relations(graph)).toEqual(["table:app:packages/db:posts → table:app:packages/db:users"]);
    expect(summary(graph).filter((s) => !s.startsWith("table:"))).toEqual([
      "app:packages/db data/migrations-drizzle ok · Migraciones de Drizzle: 1",
      "app:packages/db data/migrations-prisma ok · Migraciones de Prisma: 1",
      "app:packages/db data/orm ok · ORM: Drizzle",
      "app:packages/db data/orm ok · ORM: Prisma",
      "app:packages/db data/prisma-schema@packages/db/prisma/schema.prisma: ok · Prisma: 2 modelos en schema.prisma",
      "app:packages/db data/tables-drizzle ok · Drizzle: 2 tablas",
    ]);
  });

  it("migraciones .sql: tablas, relaciones y RLS de la parte Up, en orden natural", async () => {
    const dir = "api/db/migrations_embed";
    const { graph } = await run({
      "api/package.json": '{"name":"api"}',
      [`${dir}/0001_users.up.sql`]: lines(
        "-- create table comentada (",
        "CREATE TABLE IF NOT EXISTS public.users (id uuid PRIMARY KEY);",
        "CREATE FUNCTION f() RETURNS void AS $$ CREATE TABLE falsa (id int); $$ LANGUAGE sql;",
      ),
      [`${dir}/0001_users.down.sql`]: "DROP TABLE users;",
      [`${dir}/0002_posts.up.sql`]: lines(
        'CREATE TABLE "Posts" (',
        "  id uuid,",
        "  author uuid REFERENCES users(id),",
        "  note text DEFAULT 'REFERENCES fantasma'",
        ");",
        'ALTER TABLE "Posts" ENABLE ROW LEVEL SECURITY;',
        "CREATE TABLE tmp (id int); DROP TABLE IF EXISTS tmp CASCADE;",
      ),
      [`${dir}/0002_posts.down.sql`]: 'DROP TABLE "Posts";',
      [`${dir}/0010_rename.up.sql`]: "ALTER TABLE users RENAME TO accounts;",
      [`${dir}/0010_rename.down.sql`]: "ALTER TABLE accounts RENAME TO users;",
      "api/tests/migrations/0001_x.sql": "CREATE TABLE de_prueba (id int);",
    });
    expect(tables(graph)).toEqual([
      "table:app:api:Posts Posts ← app:api",
      "table:app:api:accounts accounts ← app:api",
    ]);
    expect(relations(graph)).toEqual(["table:app:api:Posts → table:app:api:accounts"]);
    expect(summary(graph)).toEqual([
      "app:api data/migrations-sql-updown ok · Migraciones de SQL (up/down): 3, con reversión",
      "app:api data/sql-rls ok · RLS: 1 tabla",
      "app:api data/tables-sql ok · SQL: 2 tablas",
      `table:app:api:Posts data/table-rls ok · RLS activado`,
      `table:app:api:Posts data/table-sql@${dir}/0002_posts.up.sql:1 ok · Tabla de SQL`,
      `table:app:api:accounts data/table-sql@${dir}/0001_users.up.sql:2 ok · Tabla de SQL`,
    ]);
  });

  it("migraciones .sql: goose, Flyway y un contenedor con tablas de un ORM solo cuenta", async () => {
    const { graph } = await run({
      "svc/package.json": '{"name":"svc"}',
      "svc/migrations/20260101_init.sql": lines(
        "-- +goose Up",
        "CREATE TABLE a (id int);",
        "-- +goose Down",
        "CREATE TABLE b (id int);",
      ),
      "java/package.json": '{"name":"java","dependencies":{"drizzle-orm":"0.40.0"}}',
      "java/src/schema.ts": lines(
        'import { pgTable, integer } from "drizzle-orm/pg-core";',
        'export const users = pgTable("users", { id: integer("id") });',
      ),
      "java/db/V2__b.sql": "CREATE TABLE extra (id int);",
      "java/db/V10__c.sql": "DROP TABLE extra;",
    });
    expect(tables(graph)).toEqual([
      "table:app:java:users users ← app:java",
      "table:app:svc:a a ← app:svc",
    ]);
    expect(summary(graph).filter((s) => s.includes("data/migrations"))).toEqual([
      "app:java data/migrations-flyway ok · Migraciones de Flyway: 2",
      "app:svc data/migrations-goose ok · Migraciones de goose: 1",
    ]);
  });

  it("sin la dependencia del ORM, las clases no son tablas", async () => {
    const { graph } = await run({
      "svc/pyproject.toml": '[project]\nname = "svc"\ndependencies = ["fastapi"]\n',
      "svc/models.py": "class User(models.Model):\n    pass\n",
    });
    expect(tables(graph)).toEqual([]);
  });

  it(`dibuja como mucho ${MAX_TABLES_PER_NODE} tablas por contenedor y marca el grafo como parcial`, async () => {
    const models = Array.from(
      { length: MAX_TABLES_PER_NODE + 1 },
      (_, i) => `class M${String(i).padStart(3, "0")}(models.Model):\n    pass\n`,
    );
    const { graph, truncated, warnings } = await run({
      "shop/pyproject.toml": DJANGO["shop/pyproject.toml"],
      "shop/app/models.py": `from django.db import models\n${models.join("")}`,
      "shop/app/migrations/0001_initial.py": "",
    });
    expect(tables(graph)).toHaveLength(MAX_TABLES_PER_NODE);
    expect(truncated).toBe(true);
    expect(warnings.some((w) => w.code === "code-limit")).toBe(true);
    expect(summary(graph)).toContain(
      `app:shop data/tables-django ok · Django: ${MAX_TABLES_PER_NODE + 1} modelos`,
    );
  });
});
