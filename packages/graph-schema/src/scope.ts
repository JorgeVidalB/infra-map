/**
 * Qué buscó un mapa (ADR-070). Cada mapa lleva las reglas que se le aplicaron (`analysis.rules`), y lo que dice un
 * informe sale de ahí: un mapa hecho antes de una regla no puede decir que la buscó.
 */
import { ALERT_RULE_IDS, ruleMark, type AlertRuleId, type SecretShapeId } from "./alert-rules.ts";

/** Los temas que lee una persona, en su orden. */
const AREAS = {
  secrets: "Claves y contraseñas con formatos conocidos",
  access: "Pases de acceso (JWT) y cookies de sesión",
  jwtKeys: "Claves de JWT escritas en el código o en la configuración de Spring",
  sessionKeys: "Claves de sesión de Django, Flask y Express escritas en el código",
  tls: "Conexiones que no comprueban el certificado",
  setup: "Docker, GitHub Actions y migraciones de Django",
} as const;
type Area = keyof typeof AREAS;

/** De qué tema es cada regla. Una regla nueva no compila hasta que se dice aquí. */
const RULE_AREAS: Readonly<Record<Exclude<AlertRuleId, `security/secret-${SecretShapeId}`>, Area>> =
  {
    "security/jwt-hardcoded-secret": "jwtKeys",
    "security/jwt-fallback-secret": "jwtKeys",
    "security/session-hardcoded-secret": "sessionKeys",
    "security/jwt-verification-disabled": "access",
    "security/jwt-none-algorithm": "access",
    "security/tls-verification-disabled": "tls",
    "security/token-in-web-storage": "access",
    "security/token-cookie-from-js": "access",
    "security/cookie-without-httponly": "access",
    "security/cookie-without-secure": "access",
    "security/django-insecure-cookie": "access",
    "security/env-file": "secrets",
    "data/django-runsql": "setup",
    "data/django-no-migrations": "setup",
    "deployment/pull-request-target": "setup",
    "deployment/workflow-permissions": "setup",
    "deployment/unpinned-action": "setup",
    "deployment/docker-unpinned": "setup",
    "deployment/docker-root": "setup",
    "deployment/docker-add-url": "setup",
    "deployment/docker-pipe-shell": "setup",
  };

const AREA_OF: ReadonlyMap<string, Area> = new Map(Object.entries(RULE_AREAS));
/** Las que no están en la tabla son las formas de secreto. */
const areaOf = (rule: AlertRuleId): Area => AREA_OF.get(rule) ?? "secrets";

export interface Scope {
  /** Los temas que se buscaron enteros. */
  readonly looksFor: string[];
  /** Los que Infra Map busca ahora y este mapa no, o no del todo. */
  readonly missing: string[];
}

/** Sin `rules` (mapas de antes o hechos a mano), no se sabe qué se buscó: no se dice que se buscó nada. */
export function scopeOf(rules: readonly string[] | undefined): Scope {
  const applied = new Set(rules);
  const incomplete = new Set(
    ALERT_RULE_IDS.filter((rule) => !applied.has(ruleMark(rule))).map(areaOf),
  );
  const texts = Object.entries(AREAS) as [Area, string][];
  return {
    looksFor: texts.filter(([area]) => !incomplete.has(area)).map(([, text]) => text),
    missing: texts.filter(([area]) => incomplete.has(area)).map(([, text]) => text),
  };
}

/** Si al mapa se le aplicaron todas las reglas de ahora. */
export const hasCurrentRules = (rules: readonly string[] | undefined): boolean =>
  scopeOf(rules).missing.length === 0;
