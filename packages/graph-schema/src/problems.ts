/**
 * Problemas de un grafo y su semáforo (ADR-047, F2, F4 y F5). Lo comparten el informe de la web y la salud de
 * la lista de proyectos, que calcula la API (ADR-064, T9): las mismas reglas dan siempre la misma luz.
 */
import type { AlertRuleId } from "./alert-rules.ts";
import { hasCurrentRules } from "./scope.ts";
import type { Finding, Graph } from "./schema.ts";

/** Nivel de un problema, del más al menos grave. */
export const PROBLEM_LEVELS = ["urgent", "important", "improvement"] as const;
export type ProblemLevel = (typeof PROBLEM_LEVELS)[number];

export const LIGHTS = ["red", "amber", "green", "gray"] as const;
export type Light = (typeof LIGHTS)[number];

/** Nivel de un aviso `warn` de cada regla. Un `error` es siempre urgente. */
const RULE_LEVELS: Readonly<Record<AlertRuleId, Exclude<ProblemLevel, "urgent">>> = {
  "security/jwt-hardcoded-secret": "important",
  "security/jwt-fallback-secret": "important",
  "security/session-hardcoded-secret": "important",
  "security/jwt-verification-disabled": "important",
  "security/jwt-none-algorithm": "important",
  "security/tls-verification-disabled": "important",
  "security/token-in-web-storage": "important",
  "security/token-cookie-from-js": "important",
  "security/cookie-without-httponly": "important",
  "security/cookie-without-secure": "important",
  "security/django-insecure-cookie": "important",
  "security/env-file": "important",
  "data/django-runsql": "improvement",
  "data/django-no-migrations": "important",
  "deployment/pull-request-target": "important",
  "deployment/workflow-permissions": "improvement",
  "deployment/unpinned-action": "improvement",
  "deployment/docker-unpinned": "improvement",
  "deployment/docker-root": "improvement",
  "deployment/docker-add-url": "improvement",
  "deployment/docker-pipe-shell": "improvement",
  "security/secret-github-token": "important",
  "security/secret-gitlab-token": "important",
  "security/secret-aws-access-key": "important",
  "security/secret-google-api-key": "important",
  "security/secret-stripe-key": "important",
  "security/secret-stripe-test-key": "improvement",
  "security/secret-slack-token": "important",
  "security/secret-npm-token": "important",
  "security/secret-sk-api-key": "important",
  "security/secret-jwt": "important",
  "security/secret-private-key": "important",
  "security/secret-url-credentials": "important",
};

// El `ruleId` viene del grafo: un `Map` no confunde `__proto__` con una regla.
const LEVELS: ReadonlyMap<string, ProblemLevel> = new Map(Object.entries(RULE_LEVELS));

const rank = (level: ProblemLevel) => PROBLEM_LEVELS.indexOf(level);

export interface Problem {
  /** Única en el grafo. */
  readonly key: string;
  readonly level: ProblemLevel;
  /** Los avisos que lo forman, en el orden del grafo. */
  readonly findings: readonly [Finding, ...Finding[]];
}

/** Los avisos de una misma regla son un problema; si la regla no se conoce, los de un mismo mensaje. */
function keyOf({ lens, ruleId, message }: Finding): string {
  return ruleId !== undefined && LEVELS.has(ruleId)
    ? JSON.stringify([lens, ruleId])
    : JSON.stringify([lens, ruleId ?? null, message]);
}

function levelOf({ severity, ruleId }: Finding): ProblemLevel {
  return severity === "error" ? "urgent" : (LEVELS.get(ruleId ?? "") ?? "important");
}

/** Agrupa los avisos (`warn` y `error`) en problemas. Cada uno toma el nivel de su aviso más grave. */
export function findProblems(findings: readonly Finding[]): Problem[] {
  const byKey = new Map<string, { level: ProblemLevel; findings: [Finding, ...Finding[]] }>();
  for (const finding of findings) {
    if (finding.severity !== "warn" && finding.severity !== "error") continue;
    const key = keyOf(finding);
    const level = levelOf(finding);
    const problem = byKey.get(key);
    if (problem === undefined) byKey.set(key, { level, findings: [finding] });
    else {
      problem.findings.push(finding);
      if (rank(level) < rank(problem.level)) problem.level = level;
    }
  }
  return [...byKey].map(([key, { level, findings: found }]) => ({ key, level, findings: found }));
}

export interface HealthSummary {
  readonly light: Light;
  /** Urgentes e importantes. */
  readonly problemCount: number;
  readonly urgentCount: number;
  readonly improvementCount: number;
  /** Qué falta por analizar. Solo `none` puede dar verde. */
  readonly pending: Pending;
  /** Scripts auxiliares sin analizar: no quitan el verde, pero se dicen. */
  readonly scriptCount: number;
}

/**
 * `code`: falta código de la aplicación; `unfinished`: el análisis se cortó; `rules`: no se le aplicaron todas las
 * reglas de ahora (ADR-070); `unknown`: el mapa no dice qué se revisó.
 */
export const PENDING = ["none", "code", "unfinished", "rules", "unknown"] as const;
export type Pending = (typeof PENDING)[number];

/** Los scripts de terminal, como los llama la cobertura del analizador. */
export const SCRIPT_LANGUAGE = "Shell";

const isScript = (name: string | undefined) => name === SCRIPT_LANGUAGE;

function pendingOf(
  coverage: Graph["coverage"],
  rules: Graph["analysis"]["rules"],
): Pick<HealthSummary, "pending" | "scriptCount"> {
  if (coverage === undefined) return { pending: "unknown", scriptCount: 0 };
  const { complete, languages, gaps } = coverage;
  const scriptCount = languages.find(({ name }) => isScript(name))?.files ?? 0;
  if (!complete) return { pending: "unfinished", scriptCount };
  if (!hasCurrentRules(rules)) return { pending: "rules", scriptCount };
  const isMissing =
    gaps.some(({ language }) => !isScript(language)) ||
    languages.some(({ name, status }) => status === "unsupported" && !isScript(name)) ||
    // Sin otro código, los scripts pueden ser la aplicación: ante la duda, no se da por revisada.
    (scriptCount > 0 && !languages.some(({ status }) => status === "analyzed"));
  return { pending: isMissing ? "code" : "none", scriptCount };
}

/**
 * Rojo con algo urgente; amarillo con algo importante; gris si no hay problemas pero falta algo por analizar
 * (ADR-067) o por buscar (ADR-070); verde en otro caso, aunque haya mejoras o scripts auxiliares sin analizar.
 */
export function summarizeProblems(
  problems: readonly Pick<Problem, "level">[],
  coverage: Graph["coverage"],
  /** Las que se aplicaron al hacer el mapa (`analysis.rules`). */
  rules: Graph["analysis"]["rules"],
): HealthSummary {
  const count = (level: ProblemLevel) => problems.filter((item) => item.level === level).length;
  const urgentCount = count("urgent");
  const improvementCount = count("improvement");
  const problemCount = problems.length - improvementCount;
  const { pending, scriptCount } = pendingOf(coverage, rules);
  const calm = pending === "none" ? "green" : "gray";
  return {
    light: urgentCount > 0 ? "red" : problemCount > 0 ? "amber" : calm,
    problemCount,
    urgentCount,
    improvementCount,
    pending,
    scriptCount,
  };
}
