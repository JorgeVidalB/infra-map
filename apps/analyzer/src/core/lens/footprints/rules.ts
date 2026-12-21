/**
 * Reglas de la lente de huellas (tarea 6A.3, ADR-040), como datos. Lo que llega al grafo sale
 * del catálogo o de estas listas: nombres de servicio, claves y prefijos. Nada del repo se copia,
 * salvo nombres de variables y tipos de recurso que pasan un formato estricto.
 */
import type { Family } from "../../code/languages.ts";

/**
 * Categorías del catálogo que son un servicio remoto y se dibujan como un nodo del nivel 1 (H6 y
 * H7). `cloud` y `hosting` van como `cloud:<slug>`; el resto, como `external:<clave>`.
 */
export const SERVICE_NODE_TYPES: ReadonlySet<string> = new Set([
  "ai",
  "auth",
  "cloud",
  "communication",
  "db",
  "hosting",
  "monitoring",
  "notification",
  "payment",
  "queue",
  "saas",
  "storage",
]);

/** Categorías que se dibujan como nube (`cloud:<slug>`). */
export const CLOUD_TYPES: ReadonlySet<string> = new Set(["cloud", "hosting"]);

/**
 * Motores, librerías y herramientas que se instalan en casa: con su cliente o su variable no se
 * sabe si es un servicio remoto, así que se quedan como tecnología del contenedor, sin nodo. Un
 * proveedor administrado (Neon, Atlas, RDS…) sí tiene nodo.
 */
export const LOCAL_ENGINES: ReadonlySet<string> = new Set([
  "apache_cassandra",
  "apache_couchdb",
  "apache_hadoop",
  "apache_hive",
  "apache_iceberg",
  "apache_kafka",
  "apache_solr",
  "apache_spark",
  "betterauth",
  "celery",
  "chromadb",
  "clickhouse",
  "cockroachdb",
  "couchbase",
  "cratedb",
  "duckdb",
  "elasticsearch",
  "hashicorp_vault",
  "influxdb",
  "kubernetes",
  "libsql",
  "mariadb",
  "meilisearch",
  "memcached",
  "milvusdb",
  "mongodb",
  "mssql",
  "mysql",
  "nats",
  "neo4j",
  "ollama",
  "opentelemetry",
  "percona",
  "postgresql",
  "prometheus",
  "qdrant",
  "questdb",
  "rabbitmq",
  "redis",
  "rethinkdb",
  "sqlite",
  "surrealdb",
  "tdengine",
  "timescaledb",
  "typesense",
  "uptimekuma",
  "valkey",
  "victoriametrics",
  "zipkin",
]);

/**
 * Clave del catálogo → slug del nodo `cloud:<slug>` cuando no coinciden, para que una nube
 * detectada por sus huellas y la misma nube como destino de despliegue (ADR-031, E4) sean un solo
 * nodo.
 */
export const CLOUD_SLUGS: Readonly<Record<string, string>> = {
  flyio: "fly",
  gcp: "google-cloud",
  "github.pages": "github-pages",
};

/**
 * Sufijo de host de un proveedor conocido → clave del catálogo (H4). Se buscan en plantillas,
 * configuración y código; solo sale la clave, nunca el host ni el resto del valor.
 */
export const HOST_SUFFIXES: Readonly<Record<string, string>> = {
  ".firebaseio.com": "firebase",
  ".mongodb.net": "mongodbatlas",
  ".neon.tech": "neondb",
  ".psdb.cloud": "planetscale",
  ".rds.amazonaws.com": "aws.rds",
  ".supabase.co": "supabase",
  ".turso.io": "tursodb",
  ".upstash.io": "upstash",
};

/** Máximo de nodos de servicio por análisis (H6); al pasarlo, se avisa y el grafo es parcial. */
export const MAX_SERVICE_NODES = 30;

/** Máximo de nombres de variable por archivo: acota el trabajo con un archivo hostil. */
export const MAX_ENV_NAMES_PER_FILE = 500;

/**
 * Lectura de variables de entorno en el código (H2). Las consultas solo buscan la forma; el
 * objeto o la función (`@object`) se compara después con `ENV_ACCESSORS`, y `@name` es el literal
 * con el nombre.
 */
export const ENV_QUERIES: Readonly<Record<Family, string>> = {
  js: `
    (member_expression object: (member_expression) @object property: (property_identifier) @name)
    (subscript_expression object: (member_expression) @object index: (string) @name)`,
  python: `
    (call function: [(attribute) (identifier)] @object arguments: (argument_list . (string) @name))
    (subscript value: (attribute) @object subscript: (string) @name)`,
  go: `
    (call_expression
      function: (selector_expression) @object
      arguments: (argument_list . (interpreted_string_literal) @name))`,
  java: `
    (method_invocation
      object: (identifier) @object
      name: (identifier) @method
      arguments: (argument_list . (string_literal) @name)
      (#eq? @method "getenv"))`,
  csharp: `
    (invocation_expression
      function: (member_access_expression expression: (identifier) @object name: (identifier) @method)
      arguments: (argument_list . (argument (string_literal) @name))
      (#eq? @method "GetEnvironmentVariable"))`,
  php: `
    (function_call_expression
      function: (name) @object
      arguments: (arguments . (argument [(string) (encapsed_string)] @name)))
    (subscript_expression (variable_name) @object [(string) (encapsed_string)] @name)`,
  ruby: `
    (element_reference object: (constant) @object . (string) @name)
    (call
      receiver: (constant) @object
      method: (identifier) @method
      arguments: (argument_list . (string) @name)
      (#eq? @method "fetch"))`,
  rust: `
    (call_expression function: (scoped_identifier) @object arguments: (arguments . (string_literal) @name))
    (macro_invocation macro: (identifier) @object (token_tree . (string_literal) @name))`,
  kotlin: `
    (call_expression
      (navigation_expression (identifier) @object . (identifier) @method)
      (value_arguments . (value_argument (string_literal) @name))
      (#eq? @method "getenv"))`,
};

/**
 * Literales de cadena del código, donde se buscan hosts conocidos (H4): así un host en un
 * comentario no cuenta.
 */
export const STRING_QUERIES: Readonly<Record<Family, string>> = {
  js: "[(string) (template_string)] @string",
  python: "(string) @string",
  go: "[(interpreted_string_literal) (raw_string_literal)] @string",
  java: "(string_literal) @string",
  csharp:
    "[(string_literal) (verbatim_string_literal) (raw_string_literal) (interpolated_string_expression)] @string",
  php: "[(string) (encapsed_string) (heredoc) (nowdoc)] @string",
  ruby: "[(string) (heredoc_body)] @string",
  rust: "[(string_literal) (raw_string_literal)] @string",
  kotlin: "[(string_literal) (multiline_string_literal)] @string",
};

/** Texto de `@object` que lee una variable de entorno, por familia. */
export const ENV_ACCESSORS: Readonly<Record<Family, ReadonlySet<string>>> = {
  js: new Set(["process.env", "import.meta.env"]),
  python: new Set(["os.getenv", "getenv", "os.environ.get", "environ.get", "os.environ"]),
  go: new Set(["os.Getenv", "os.LookupEnv"]),
  // `System.getenv("X")`: la consulta ya exige el método.
  java: new Set(["System"]),
  // `Environment.GetEnvironmentVariable("X")`: la consulta ya exige el método.
  csharp: new Set(["Environment"]),
  // `getenv("X")`, `env("X")` de Laravel y `$_ENV["X"]`, `$_SERVER["X"]`.
  php: new Set(["getenv", "env", "$_ENV", "$_SERVER"]),
  // `ENV["X"]` y `ENV.fetch("X")`.
  ruby: new Set(["ENV"]),
  // `env::var("X")` (con o sin `std::`), dotenvy y las macros `env!` y `option_env!`.
  rust: new Set([
    "env::var",
    "env::var_os",
    "std::env::var",
    "std::env::var_os",
    "dotenvy::var",
    "env",
    "option_env",
  ]),
  // `System.getenv("X")`, como en Java: la consulta ya exige el método.
  kotlin: new Set(["System"]),
};
