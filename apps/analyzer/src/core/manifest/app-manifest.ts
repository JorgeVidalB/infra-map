/**
 * Forma común de un manifiesto de app leído (tarea 6A.3b, ADR-044, M1). La producen los lectores
 * de `composer.json`, `Gemfile` y `Cargo.toml`, y la consume `createManifestDetector`. Un lenguaje
 * nuevo solo escribe su lector: el detector, el catálogo y las lentes ya saben qué hacer.
 *
 * Todo campo ya pasó un formato estricto en el lector: aquí no llega texto libre del repo.
 */
export interface AppManifest {
  /** `false` si el manifiesto no describe una app (la raíz de un workspace de Cargo). */
  isApp: boolean;
  /** Nombre del proyecto (sin validar como nombre visible: lo hace el detector). */
  name?: string | undefined;
  /** Versión del lenguaje (`8.2`, `3.3.0`, `1.80`), con formato estricto. */
  languageVersion?: string | undefined;
  /** Dependencias de ejecución: nombre válido en su registro → versión exacta, si la hay. */
  dependencies: Map<string, string | undefined>;
}

/** Versión exacta `X.Y.Z`: la única que se copia como versión de una tecnología. */
export const EXACT_VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

/** Versión de un lenguaje: `8`, `8.2` o `8.2.1`. */
export const LANGUAGE_VERSION = /^\d{1,3}(?:\.\d{1,3}){0,2}$/;

/** `true` si el valor es un objeto plano (no `null` ni un array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Propiedad propia (nunca heredada del prototipo). */
export function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
