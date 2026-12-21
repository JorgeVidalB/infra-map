/**
 * Reglas de PHP, Ruby y Rust (tarea 6A.3b, ADR-044, M3) y de Maven y NuGet (tarea 6A.3c,
 * ADR-045, C7) que faltan en el catálogo de `stack-analyser`.
 *
 * El catálogo trae unas 250 reglas por ecosistema (SDKs, bases de datos, Sentry, Stripe…) y
 * Laravel, pero no Rails, Sinatra ni los frameworks web de Rust: sin ellas una API Rails o Axum
 * saldría como `module`. Como en `go-extra.ts`, la tabla es corta a propósito y un test comprueba
 * que no duplica el catálogo. Un ecosistema nuevo de manifiesto añade aquí su entrada.
 *
 * Maven y NuGet no tienen reglas en el catálogo: todo lo que se detecta de Java y .NET sale de
 * aquí. Las claves de NuGet van en minúsculas (los ids no distinguen mayúsculas, `tableKey`).
 */
import type { TechInfo } from "./catalog.ts";

/** Ecosistemas con tabla propia en este archivo. */
export type ManifestExtraEcosystem = "php" | "ruby" | "rust" | "maven" | "nuget";

/** Tecnologías que el catálogo no tiene. Las claves no deben existir en él. */
export const MANIFEST_EXTRA_TECHS: Readonly<Record<string, Omit<TechInfo, "key">>> = {
  // PHP
  cakephp: { name: "CakePHP", type: "framework" },
  codeigniter: { name: "CodeIgniter", type: "framework" },
  slim: { name: "Slim", type: "framework" },
  // Ruby
  grape: { name: "Grape", type: "framework" },
  hanami: { name: "Hanami", type: "framework" },
  sidekiq: { name: "Sidekiq", type: "queue" },
  sinatra: { name: "Sinatra", type: "framework" },
  // Rust
  actix: { name: "Actix Web", type: "framework" },
  axum: { name: "Axum", type: "framework" },
  rocket: { name: "Rocket", type: "framework" },
  warp: { name: "warp", type: "framework" },
  // Java y Kotlin
  hibernate: { name: "Hibernate", type: "orm" },
  javalin: { name: "Javalin", type: "framework" },
  ktor: { name: "Ktor", type: "framework" },
  micronaut: { name: "Micronaut", type: "framework" },
  quarkus: { name: "Quarkus", type: "framework" },
  "spring-boot": { name: "Spring Boot", type: "framework" },
  // .NET
  dotnet: { name: ".NET", type: "language" },
  aspnetcore: { name: "ASP.NET Core", type: "framework" },
  entityframework: { name: "Entity Framework Core", type: "orm" },
  // Bases de datos sin regla en el catálogo
  sqlserver: { name: "SQL Server", type: "db" },
};

/**
 * Dependencia → clave de tecnología (del catálogo, de `MANIFEST_EXTRA_TECHS` o de otra tabla
 * propia, como `grpc` de `go-extra.ts`). Nombres tal como se publican en cada registro.
 */
export const MANIFEST_EXTRA_DEPENDENCIES: Readonly<
  Record<ManifestExtraEcosystem, Readonly<Record<string, string>>>
> = {
  php: {
    "cakephp/cakephp": "cakephp",
    "codeigniter4/framework": "codeigniter",
    "slim/slim": "slim",
    "symfony/framework-bundle": "symfony",
  },
  ruby: {
    grape: "grape",
    hanami: "hanami",
    rails: "rails",
    railties: "rails",
    sidekiq: "sidekiq",
    sinatra: "sinatra",
  },
  rust: {
    "actix-web": "actix",
    axum: "axum",
    rocket: "rocket",
    tonic: "grpc",
    "tokio-postgres": "postgresql",
    warp: "warp",
  },
  maven: {
    "com.microsoft.sqlserver:mssql-jdbc": "sqlserver",
    "com.mysql:mysql-connector-j": "mysql",
    "com.rabbitmq:amqp-client": "rabbitmq",
    "com.stripe:stripe-java": "stripe",
    "io.grpc:grpc-netty-shaded": "grpc",
    "io.grpc:grpc-stub": "grpc",
    "io.javalin:javalin": "javalin",
    "io.ktor:ktor-server-core": "ktor",
    "io.ktor:ktor-server-core-jvm": "ktor",
    "io.lettuce:lettuce-core": "redis",
    "io.micronaut:micronaut-http-server-netty": "micronaut",
    "io.micronaut:micronaut-runtime": "micronaut",
    "io.quarkus:quarkus-core": "quarkus",
    "io.quarkus:quarkus-rest": "quarkus",
    "io.quarkus:quarkus-resteasy-reactive": "quarkus",
    "io.sentry:sentry": "sentry",
    "mysql:mysql-connector-java": "mysql",
    "org.apache.kafka:kafka-clients": "apache_kafka",
    "org.flywaydb:flyway-core": "flyway",
    "org.hibernate.orm:hibernate-core": "hibernate",
    "org.hibernate:hibernate-core": "hibernate",
    "org.liquibase:liquibase-core": "liquibase",
    "org.mariadb.jdbc:mariadb-java-client": "mariadb",
    "org.mongodb:mongodb-driver-sync": "mongodb",
    "org.postgresql:postgresql": "postgresql",
    "org.springframework.boot:spring-boot": "spring-boot",
    "org.springframework.boot:spring-boot-starter": "spring-boot",
    "org.springframework.boot:spring-boot-starter-amqp": "rabbitmq",
    "org.springframework.boot:spring-boot-starter-data-jpa": "hibernate",
    "org.springframework.boot:spring-boot-starter-data-mongodb": "mongodb",
    "org.springframework.boot:spring-boot-starter-data-redis": "redis",
    "org.springframework.boot:spring-boot-starter-parent": "spring-boot",
    "org.springframework.boot:spring-boot-starter-web": "spring-boot",
    "org.springframework.boot:spring-boot-starter-webflux": "spring-boot",
    "org.springframework.kafka:spring-kafka": "apache_kafka",
    "org.xerial:sqlite-jdbc": "sqlite",
    "redis.clients:jedis": "redis",
  },
  nuget: {
    "confluent.kafka": "apache_kafka",
    "grpc.aspnetcore": "grpc",
    "microsoft.aspnetcore.app": "aspnetcore",
    "microsoft.data.sqlclient": "sqlserver",
    "microsoft.data.sqlite": "sqlite",
    "microsoft.entityframeworkcore": "entityframework",
    "microsoft.entityframeworkcore.sqlserver": "sqlserver",
    "mongodb.driver": "mongodb",
    "mysql.data": "mysql",
    mysqlconnector: "mysql",
    npgsql: "postgresql",
    "npgsql.entityframeworkcore.postgresql": "postgresql",
    "pomelo.entityframeworkcore.mysql": "mysql",
    "rabbitmq.client": "rabbitmq",
    sentry: "sentry",
    "sentry.aspnetcore": "sentry",
    "stackexchange.redis": "redis",
    "stripe.net": "stripe",
  },
};
