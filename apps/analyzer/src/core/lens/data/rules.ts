/**
 * Reglas de la lente de datos como datos (ADR-031, E6 y E7). Lo que llega al grafo sale de estas
 * listas o pasa por `IDENTIFIER`: nada del repo se copia sin un formato estricto.
 */
import type { DependencyEcosystem } from "../../tech/catalog.ts";

/** ORM y bibliotecas de acceso a datos por ecosistema (nombre normalizado → etiqueta). */
export const ORM_LIBRARIES: Readonly<Record<DependencyEcosystem, ReadonlyMap<string, string>>> = {
  npm: new Map([
    ["@mikro-orm/core", "MikroORM"],
    ["@prisma/client", "Prisma"],
    ["drizzle-orm", "Drizzle"],
    ["knex", "Knex"],
    ["kysely", "Kysely"],
    ["mongoose", "Mongoose"],
    ["objection", "Objection"],
    ["prisma", "Prisma"],
    ["sequelize", "Sequelize"],
    ["typeorm", "TypeORM"],
  ]),
  python: new Map([
    ["django", "Django ORM"],
    ["flask-sqlalchemy", "Flask-SQLAlchemy"],
    ["mongoengine", "MongoEngine"],
    ["peewee", "Peewee"],
    ["pony", "Pony ORM"],
    ["sqlalchemy", "SQLAlchemy"],
    ["sqlmodel", "SQLModel"],
    ["tortoise-orm", "Tortoise ORM"],
  ]),
  // Go (tarea 6A.2, ADR-039, G6): ruta del módulo sin versión mayor. Los drivers (pgx, lib/pq)
  // no son ORM: salen como Postgres en el stack.
  golang: new Map([
    ["entgo.io/ent", "ent"],
    ["github.com/jmoiron/sqlx", "sqlx"],
    ["github.com/uptrace/bun", "Bun"],
    ["gorm.io/gorm", "GORM"],
  ]),
  // PHP, Ruby y Rust (tarea 6A.3b, ADR-044, M4): Laravel y Rails traen su ORM consigo.
  php: new Map([
    ["doctrine/orm", "Doctrine"],
    ["illuminate/database", "Eloquent"],
    ["laravel/framework", "Eloquent"],
  ]),
  ruby: new Map([
    ["activerecord", "Active Record"],
    ["mongoid", "Mongoid"],
    ["rails", "Active Record"],
    ["sequel", "Sequel"],
  ]),
  rust: new Map([
    ["diesel", "Diesel"],
    ["sea-orm", "SeaORM"],
    ["sqlx", "SQLx"],
  ]),
  maven: new Map([
    ["jakarta.persistence:jakarta.persistence-api", "JPA"],
    ["org.hibernate.orm:hibernate-core", "Hibernate"],
    ["org.hibernate:hibernate-core", "Hibernate"],
    ["org.jetbrains.exposed:exposed-core", "Exposed"],
    ["org.jooq:jooq", "jOOQ"],
    ["org.mybatis:mybatis", "MyBatis"],
    ["org.mybatis.spring.boot:mybatis-spring-boot-starter", "MyBatis"],
    ["org.springframework.boot:spring-boot-starter-data-jpa", "Spring Data JPA"],
  ]),
  nuget: new Map([
    ["dapper", "Dapper"],
    ["linq2db", "LINQ to DB"],
    ["microsoft.entityframeworkcore", "Entity Framework Core"],
    ["nhibernate", "NHibernate"],
  ]),
};

/** Familias de modelos que se convierten en tablas (E7) y la dependencia que las activa. */
/** `sql`: tablas leídas de migraciones `.sql` (6A.4, ADR-042); no depende de ninguna librería. */
export type ModelFamily = "django" | "sqlalchemy" | "drizzle" | "sql";

export const FAMILY_DEPENDENCIES: Readonly<Record<ModelFamily, readonly string[]>> = {
  django: ["django"],
  sqlalchemy: ["flask-sqlalchemy", "sqlalchemy", "sqlmodel"],
  drizzle: ["drizzle-orm"],
  sql: [],
};

export const FAMILY_LABELS: Readonly<Record<ModelFamily, string>> = {
  django: "Django",
  sqlalchemy: "SQLAlchemy",
  drizzle: "Drizzle",
  sql: "SQL",
};

/** Campos de Django que apuntan a otro modelo (también los de modelcluster y mptt). */
export const DJANGO_RELATION_FIELDS: ReadonlySet<string> = new Set([
  "ForeignKey",
  "ManyToManyField",
  "OneToOneField",
  "ParentalKey",
  "ParentalManyToManyField",
  "TreeForeignKey",
]);

/**
 * Bases de librerías que ya son modelos de Django (concretos o abstractos): una clase que hereda
 * de ellas también lo es. Se comparan por el último segmento del nombre.
 */
export const DJANGO_MODEL_BASES: ReadonlySet<string> = new Set([
  "AbstractBaseUser",
  "AbstractDocument",
  "AbstractEmailForm",
  "AbstractForm",
  "AbstractFormSubmission",
  "AbstractImage",
  "AbstractRendition",
  "AbstractUser",
  "BaseGenericSetting",
  "BaseSiteSetting",
  "ClusterableModel",
  "MPTTModel",
  "Model",
  "Orderable",
  "Page",
  "PolymorphicModel",
  "TimeStampedModel",
  "TranslatableModel",
]);

/** Funciones de Drizzle que declaran una tabla (`pgTable("users", …)`). */
export const DRIZZLE_TABLE_FUNCTIONS: ReadonlySet<string> = new Set([
  "mysqlTable",
  "pgTable",
  "singlestoreTable",
  "sqliteTable",
]);

/** Nombre de modelo, tabla o variable que puede llegar al grafo. */
export const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

/** Tablas que se dibujan como mucho por contenedor; el resto solo se cuenta. */
export const MAX_TABLES_PER_NODE = 150;
/** Aristas `fk` como mucho en todo el grafo. */
export const MAX_RELATIONS = 1000;

/** Migración de Django: `<app>/migrations/0001_initial.py`. */
export const DJANGO_MIGRATION = /(?:^|\/)migrations\/\d{4}_[A-Za-z0-9_]{1,200}\.py$/;
/** Migración de Prisma: `prisma/migrations/<carpeta>/migration.sql`. */
export const PRISMA_MIGRATION = /(?:^|\/)prisma\/migrations\/[^/]{1,200}\/migration\.sql$/;
/** Modelo de `schema.prisma`: `model User {`. */
export const PRISMA_MODEL = /^\s*model\s+[A-Za-z_][A-Za-z0-9_]{0,99}\s*\{/;

/** Herramientas de migraciones (E6). */
export type MigrationTool =
  | "django"
  | "alembic"
  | "prisma"
  | "drizzle"
  | "sql-updown"
  | "flyway"
  | "goose"
  | "dbmate"
  | "sql";

export const MIGRATION_LABELS: Readonly<Record<MigrationTool, string>> = {
  django: "Django",
  alembic: "Alembic",
  prisma: "Prisma",
  drizzle: "Drizzle",
  "sql-updown": "SQL (up/down)",
  flyway: "Flyway",
  goose: "goose",
  dbmate: "dbmate",
  sql: "SQL",
};
