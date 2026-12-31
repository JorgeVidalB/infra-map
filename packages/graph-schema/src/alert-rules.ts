/**
 * Reglas del analizador que pueden avisar (`warn` o `error`), por su `ruleId` (tarea 6B.1, ADR-047).
 *
 * No forma parte del esquema: `ruleId` sigue siendo texto libre y un grafo de otro productor puede
 * traer cualquier otro. Esta lista une a los dos lados del contrato con tipos: el analizador no
 * compila si avisa con una regla que no está aquí, y el informe de la web no compila si a una regla
 * de aquí le falta su ficha.
 */

/** Formas de secreto con nombre: cada una avisa como `security/secret-<id>`. */
export const SECRET_SHAPE_IDS = [
  "github-token",
  "gitlab-token",
  "aws-access-key",
  "google-api-key",
  "stripe-key",
  "stripe-test-key",
  "slack-token",
  "npm-token",
  "sk-api-key",
  "jwt",
  "private-key",
  "url-credentials",
] as const;

export type SecretShapeId = (typeof SECRET_SHAPE_IDS)[number];

const FIXED_RULE_IDS = [
  "security/jwt-hardcoded-secret",
  "security/jwt-fallback-secret",
  "security/session-hardcoded-secret",
  "security/jwt-verification-disabled",
  "security/jwt-none-algorithm",
  "security/tls-verification-disabled",
  "security/token-in-web-storage",
  "security/token-cookie-from-js",
  "security/cookie-without-httponly",
  "security/cookie-without-secure",
  "security/django-insecure-cookie",
  "security/env-file",
  "data/django-runsql",
  "data/django-no-migrations",
  "deployment/pull-request-target",
  "deployment/workflow-permissions",
  "deployment/unpinned-action",
  "deployment/docker-unpinned",
  "deployment/docker-root",
  "deployment/docker-add-url",
  "deployment/docker-pipe-shell",
] as const;

export type AlertRuleId = (typeof FIXED_RULE_IDS)[number] | `security/secret-${SecretShapeId}`;

/** Todas, en un orden fijo. */
export const ALERT_RULE_IDS: readonly AlertRuleId[] = [
  ...FIXED_RULE_IDS,
  ...SECRET_SHAPE_IDS.map((id) => `security/secret-${id}` as const),
];

/**
 * Cuántas veces se amplió lo que busca una regla. Súbela al hacer que encuentre más casos: así un mapa de antes no
 * dice que los buscó (ADR-070).
 */
const RULE_REVISIONS: Partial<Record<AlertRuleId, number>> = {};

/** Cómo apunta un mapa que se le aplicó una regla (`analysis.rules`). */
export function ruleMark(rule: AlertRuleId): string {
  const revision = RULE_REVISIONS[rule];
  return revision === undefined ? rule : `${rule}@${revision}`;
}

/**
 * Reglas que se pueden arreglar con un PR cambiando un valor ya escrito (ADR-061, A1). No todos sus
 * lugares se pueden: si la opción falta, o el lenguaje es otro, quedan las instrucciones de la ficha.
 */
export const FIXABLE_RULE_IDS = [
  "security/cookie-without-httponly",
  "security/cookie-without-secure",
  "security/django-insecure-cookie",
  "security/tls-verification-disabled",
] as const satisfies readonly AlertRuleId[];

export type FixableRuleId = (typeof FIXABLE_RULE_IDS)[number];
