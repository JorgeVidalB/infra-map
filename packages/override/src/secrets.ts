/**
 * Formas conocidas de secreto (ADR-019, H5). El grafo nunca debe contener un secreto (ADR-009):
 * un texto libre que llega al grafo y tiene una de estas formas se descarta entero.
 *
 * No detecta secretos sin forma reconocible (una contraseña cualquiera): es una red de seguridad,
 * no una garantía. Las expresiones no tienen cuantificadores anidados ni alternativas que se
 * solapen, así que su coste es lineal en el tamaño del texto.
 */
import type { SecretShapeId } from "@infra-map/graph-schema/alert-rules";

/**
 * Forma de secreto con nombre, para la lente de seguridad (ADR-029, S2). `severity`: `error` si
 * la forma basta para saber que es un secreto real; `warn` si suele ser un valor de desarrollo
 * (claves de prueba de Stripe, `postgres://usuario:clave@db`).
 */
export interface SecretShape {
  /** Va en `ruleId` (`security/secret-<id>`). */
  id: SecretShapeId;
  /** Nombre visible, en el mensaje del hallazgo. */
  label: string;
  severity: "warn" | "error";
  pattern: RegExp;
}

export const SECRET_SHAPES: readonly SecretShape[] = [
  // GitHub: tokens clásicos (ghp_, gho_, ghu_, ghs_, ghr_) y de grano fino.
  {
    id: "github-token",
    label: "token de GitHub",
    severity: "error",
    pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  },
  {
    id: "github-token",
    label: "token de GitHub",
    severity: "error",
    pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  },
  {
    id: "gitlab-token",
    label: "token de GitLab",
    severity: "error",
    pattern: /\bglpat-[A-Za-z0-9_-]{20,}/,
  },
  // AWS: id de clave de acceso.
  {
    id: "aws-access-key",
    label: "clave de acceso de AWS",
    severity: "error",
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  },
  {
    id: "google-api-key",
    label: "clave de API de Google",
    severity: "error",
    pattern: /\bAIza[0-9A-Za-z_-]{35}/,
  },
  // Stripe (secretas y restringidas). Las de prueba no mueven dinero.
  {
    id: "stripe-key",
    label: "clave de Stripe",
    severity: "error",
    pattern: /\b[rs]k_live_[A-Za-z0-9]{10,}/,
  },
  {
    id: "stripe-test-key",
    label: "clave de prueba de Stripe",
    severity: "warn",
    pattern: /\b[rs]k_test_[A-Za-z0-9]{10,}/,
  },
  {
    id: "slack-token",
    label: "token de Slack",
    severity: "error",
    pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
  },
  { id: "npm-token", label: "token de npm", severity: "error", pattern: /\bnpm_[A-Za-z0-9]{36}/ },
  // Claves de API con prefijo `sk-` (OpenAI, Anthropic…).
  {
    id: "sk-api-key",
    label: "clave de API (sk-)",
    severity: "error",
    pattern: /\bsk-[A-Za-z0-9_-]{20,}/,
  },
  // JWT: cabecera y carga en base64url que empiezan por `{"`.
  {
    id: "jwt",
    label: "JWT",
    severity: "error",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./,
  },
  // Claves privadas PEM.
  {
    id: "private-key",
    label: "clave privada",
    severity: "error",
    pattern: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY/,
  },
  // URL con usuario y contraseña (`esquema://usuario:clave@host`).
  {
    id: "url-credentials",
    label: "URL con usuario y contraseña",
    severity: "warn",
    pattern: /:\/\/[^\s/@:]{0,256}:[^\s/@]{1,256}@/,
  },
];

/** Formas de secreto que aparecen en el texto, sin repetir ids y en el orden de la lista. */
export function secretShapesIn(text: string): SecretShape[] {
  const found: SecretShape[] = [];
  for (const shape of SECRET_SHAPES) {
    if (shape.pattern.test(text) && !found.some((s) => s.id === shape.id)) found.push(shape);
  }
  return found;
}

/** `true` si el texto contiene algo con forma de secreto conocido. */
export function looksLikeSecret(text: string): boolean {
  return SECRET_SHAPES.some((shape) => shape.pattern.test(text));
}

/** Longitud mínima de una serie alfanumérica que se considera un token aleatorio (P1 de la 3.8). */
export const RANDOM_RUN_MIN = 24;

/**
 * `true` si el texto tiene una serie de al menos `RANDOM_RUN_MIN` letras y dígitos seguidos que
 * mezcla ambos (ej. un token hexadecimal o base36 sin prefijo). Un nombre legible separa sus
 * palabras con `-`, `_` o `.`, así que no la tiene. Recorrido lineal, sin expresiones regulares.
 */
export function hasRandomRun(text: string): boolean {
  let length = 0;
  let letters = false;
  let digits = false;
  for (const char of text) {
    const isDigit = char >= "0" && char <= "9";
    const isLetter = (char >= "a" && char <= "z") || (char >= "A" && char <= "Z");
    if (!isDigit && !isLetter) {
      length = 0;
      letters = false;
      digits = false;
      continue;
    }
    length++;
    letters ||= isLetter;
    digits ||= isDigit;
    if (length >= RANDOM_RUN_MIN && letters && digits) return true;
  }
  return false;
}

/**
 * Nombre del repo que puede llegar al grafo (proyecto npm o PyPI, servicio de compose): sin forma
 * de secreto conocida ni series aleatorias largas. Si no lo es, el detector usa la carpeta.
 */
export function isSafeName(name: string): boolean {
  return !looksLikeSecret(name) && !hasRandomRun(name);
}
