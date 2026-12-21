/**
 * Tipo de contenedor a partir de sus tecnologías (ADR-014, D2). Heurística propia: las
 * categorías del catálogo no bastan (ej. Express es `tool` y Next.js es `framework`).
 * Las claves son las del catálogo; un test comprueba que siguen existiendo al actualizarlo.
 */
import type { TechInfo } from "./catalog.ts";

export type ContainerKind = "frontend" | "backend" | "module";

/** Categorías que indican una interfaz de usuario. */
const FRONTEND_TYPES: ReadonlySet<string> = new Set(["ui_framework", "ssg"]);

/** Frameworks de interfaz que el catálogo no clasifica como `ui_framework` ni `ssg`. */
export const FRONTEND_KEYS: ReadonlySet<string> = new Set([
  "nextjs",
  "nuxtjs",
  "remixrun",
  "sveltekit",
  "tanstackstart",
]);

/** Categorías que indican un servicio con estado o acceso a datos. */
const BACKEND_TYPES: ReadonlySet<string> = new Set(["db", "orm", "queue"]);

/**
 * Frameworks de servidor HTTP: Node (ADR-014), Python (tarea 3.5, ADR-017), Go (ADR-039) y PHP,
 * Ruby y Rust (tarea 6A.3b, ADR-044) y Java, Kotlin y .NET (tarea 6A.3c, ADR-045).
 */
export const BACKEND_KEYS: ReadonlySet<string> = new Set([
  "actix",
  "adonisjs",
  "aspnetcore",
  "axum",
  "cakephp",
  "codeigniter",
  "chi",
  "django",
  "echo",
  "elysiajs",
  "express",
  "fastapi",
  "fastify",
  "fiber",
  "flask",
  "gin",
  "grape",
  "grpc",
  "hanami",
  "honojs",
  "javalin",
  "koa",
  "ktor",
  "laravel",
  "micronaut",
  "nestjs",
  "quarkus",
  "rails",
  "rocket",
  "sinatra",
  "slim",
  "spring-boot",
  "symfony",
  "warp",
]);

/**
 * `frontend` si hay una interfaz, si no `backend` si hay un servidor o acceso a datos, si no
 * `module` (librería o herramienta). Recibe solo las tecnologías de ejecución, no las de
 * desarrollo (ADR-014, D3).
 */
export function inferContainerKind(techs: readonly TechInfo[]): ContainerKind {
  if (techs.some((t) => FRONTEND_TYPES.has(t.type) || FRONTEND_KEYS.has(t.key))) {
    return "frontend";
  }
  if (techs.some((t) => BACKEND_TYPES.has(t.type) || BACKEND_KEYS.has(t.key))) return "backend";
  return "module";
}

/**
 * Categorías de servicios remotos (3.8, P2–P3). La versión de su paquete es la del cliente o
 * driver, no la del servicio: `pg: "^8.8.0"` no es Postgres 8 y `elasticsearch==5.5.3` no dice
 * qué Elasticsearch corre. La del servicio llega por la imagen de docker-compose.
 */
export const SERVICE_TYPES: ReadonlySet<string> = new Set([
  "ai",
  "analytics",
  "auth",
  "cloud",
  "cms",
  "collaboration",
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

/** `true` si la versión de la dependencia puede copiarse como versión de la tecnología. */
export function versionDescribesTech(tech: TechInfo): boolean {
  return !SERVICE_TYPES.has(tech.type);
}
