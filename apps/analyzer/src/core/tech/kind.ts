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

/** Frameworks de servidor HTTP: Node (ADR-014) y Python (tarea 3.5, ADR-017). */
export const BACKEND_KEYS: ReadonlySet<string> = new Set([
  "adonisjs",
  "django",
  "elysiajs",
  "express",
  "fastapi",
  "fastify",
  "flask",
  "honojs",
  "koa",
  "nestjs",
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
