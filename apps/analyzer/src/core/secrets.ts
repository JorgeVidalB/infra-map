/**
 * Formas conocidas de secreto (ADR-019, H5). El grafo nunca debe contener un secreto (ADR-009):
 * un texto libre que llega al grafo y tiene una de estas formas se descarta entero.
 *
 * No detecta secretos sin forma reconocible (una contraseña cualquiera): es una red de seguridad,
 * no una garantía. Las expresiones no tienen cuantificadores anidados ni alternativas que se
 * solapen, así que su coste es lineal en el tamaño del texto.
 */
const SECRET_SHAPES: readonly RegExp[] = [
  // GitHub: tokens clásicos (ghp_, gho_, ghu_, ghs_, ghr_) y de grano fino.
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  // GitLab.
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  // AWS: id de clave de acceso.
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  // Google API key.
  /\bAIza[0-9A-Za-z_-]{35}/,
  // Stripe (secretas y restringidas).
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{10,}/,
  // Slack.
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
  // npm.
  /\bnpm_[A-Za-z0-9]{36}/,
  // Claves de API con prefijo `sk-` (OpenAI, Anthropic…).
  /\bsk-[A-Za-z0-9_-]{20,}/,
  // JWT: cabecera y carga en base64url que empiezan por `{"`.
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\./,
  // Claves privadas PEM.
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY/,
  // URL con usuario y contraseña (`esquema://usuario:clave@host`).
  /:\/\/[^\s/@:]{0,256}:[^\s/@]{1,256}@/,
];

/** `true` si el texto contiene algo con forma de secreto conocido. */
export function looksLikeSecret(text: string): boolean {
  return SECRET_SHAPES.some((shape) => shape.test(text));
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
