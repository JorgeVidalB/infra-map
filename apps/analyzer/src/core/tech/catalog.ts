/**
 * Catálogo de tecnologías (ADR-013): interfaz propia. Los detectores solo conocen esta interfaz;
 * la implementación con `@specfy/stack-analyser` vive en `stack-analyser.ts` y se puede
 * reemplazar sin tocarlos.
 *
 * Al catálogo solo llegan nombres de dependencias ya filtrados, nunca contenido de archivos.
 */
import { compare } from "../repo/reader.ts";

/** Ecosistemas soportados: paquetes npm e imágenes Docker. `python` se agrega en la tarea 3.5. */
export type Ecosystem = "npm" | "docker";

/** Tecnología del catálogo. `key` es estable; `name` es el nombre visible. */
export interface TechInfo {
  key: string;
  name: string;
  /** Categoría del catálogo (ej. `ui_framework`, `db`, `orm`). */
  type: string;
}

/** Tecnología detectada a partir de una dependencia. */
export interface TechMatch extends TechInfo {
  /** Dependencia que la activó (la primera en orden, si hay varias). */
  dependency: string;
}

export interface TechCatalog {
  /** Tecnologías que activan esas dependencias, sin repetir y ordenadas por `key`. */
  fromDependencies(ecosystem: Ecosystem, names: Iterable<string>): TechMatch[];
  /** Una tecnología por su clave (ej. `nodejs`), si existe en el catálogo. */
  byKey(key: string): TechInfo | undefined;
}

/** Nombres máximos por consulta: acota el trabajo de las expresiones regulares del catálogo. */
export const MAX_DEPENDENCY_NAMES = 2000;

/** Longitud máxima de un nombre de paquete npm. */
export const NPM_NAME_MAX_LENGTH = 214;

/** Reglas de nombres de npm (minúsculas, con scope opcional). */
const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

/** `true` si `name` es un nombre de paquete npm válido. */
export function isNpmName(name: string): boolean {
  return name.length <= NPM_NAME_MAX_LENGTH && NPM_NAME.test(name);
}

/** Longitud máxima de un nombre de imagen Docker (sin etiqueta ni digest). */
export const DOCKER_IMAGE_MAX_LENGTH = 255;

/**
 * Nombre de imagen Docker sin etiqueta ni digest: registro opcional (con puerto) y rutas en
 * minúsculas (ej. `postgres`, `bitnami/postgresql`, `docker.elastic.co/elasticsearch/x`).
 */
const DOCKER_IMAGE =
  /^(?:[a-z0-9.-]+(?::\d{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;

/** `true` si `name` es un nombre de imagen Docker válido (sin etiqueta ni digest). */
export function isDockerImageName(name: string): boolean {
  return name.length <= DOCKER_IMAGE_MAX_LENGTH && DOCKER_IMAGE.test(name);
}

/**
 * Prepara la entrada del catálogo: descarta nombres no válidos, quita repetidos, ordena (para que
 * el resultado no dependa del orden del manifiesto) y recorta a `MAX_DEPENDENCY_NAMES`.
 */
export function sanitizeDependencyNames(ecosystem: Ecosystem, names: Iterable<string>): string[] {
  const valid = new Set<string>();
  for (const name of names) {
    const ok = ecosystem === "npm" ? isNpmName(name) : isDockerImageName(name);
    if (ok) valid.add(name);
  }
  return [...valid].toSorted(compare).slice(0, MAX_DEPENDENCY_NAMES);
}
