/**
 * Ruido de la lente de seguridad: cuándo un posible secreto baja a `info`.
 *
 * - Un secreto genérico, por el sitio donde está (ADR-041) o por su contraseña y su host (ADR-048).
 * - Una clave de proveedor, solo si su propio texto descarta que sea una clave (ADR-048): el sitio
 *   donde está no basta. En la duda se sigue avisando.
 */
import type { RepoFile } from "../../repo/reader.ts";
import { SECRET_SHAPES, type SecretShape } from "@infra-map/override/secrets";
import { isTemplateFile, WORKFLOWS_DIR } from "./files.ts";

/** Dónde aparece el secreto genérico, si es un sitio de ejemplo o de desarrollo. */
export type NoiseContext = "plantilla" | "docker-compose" | "workflow";

/** Compose de cualquier variante, también la de pruebas. */
const COMPOSE_NAME = /^(?:docker-)?compose(?:[.-][\w.-]{0,60})?\.ya?ml$/i;

export function noiseContext(file: RepoFile): NoiseContext | undefined {
  if (isTemplateFile(file.name)) return "plantilla";
  if (COMPOSE_NAME.test(file.name)) return "docker-compose";
  if (file.dir === WORKFLOWS_DIR) return "workflow";
  return undefined;
}

/** `true` si la forma es genérica (no de un proveedor concreto): solo esas pueden ser ruido. */
export function isGenericShape(shape: SecretShape): boolean {
  return shape.severity === "warn";
}

/** Contraseñas de relleno típicas de ejemplos y entornos locales (R3). Se comparan en minúsculas. */
const PLACEHOLDERS: ReadonlySet<string> = new Set([
  "admin",
  "changeit",
  "changeme",
  "clave",
  "contrasena",
  "contraseña",
  "dev",
  "example",
  "guest",
  "pass",
  "passwd",
  "password",
  "postgres",
  "pwd",
  "root",
  "secret",
  "test",
  "token",
  "user",
  "…",
]);

/** Comienzos de un valor que se rellena al ejecutar: `${VAR}`, `$VAR`, `{var}`, `#{var}`, `<var>`. */
const VARIABLE_STARTS = ["$", "{", "#{", "<", "%("];

/**
 * URL con usuario y contraseña; el tercer grupo es lo que sigue a la `@` (host y puerto). Va en una
 * anticipación para no consumirlo: ahí puede empezar otra URL.
 */
const URL_CREDENTIALS = /:\/\/([^\s/@:]{0,256}):([^\s/@]{1,256})@(?=([^\s/?#"'`]{0,256}))/g;

/** Por qué las credenciales de una línea no son un riesgo. */
export type CredentialNoise = "relleno" | "local";

/**
 * `relleno` si todas las contraseñas de las URL de la línea son de relleno, iguales al usuario o
 * tomadas de una variable; `local` si las demás apuntan a este equipo o a un dominio de ejemplo;
 * `undefined` si alguna puede ser real.
 */
export function credentialNoise(line: string): CredentialNoise | undefined {
  let noise: CredentialNoise | undefined;
  for (const [, user = "", password = "", authority = ""] of line.matchAll(URL_CREDENTIALS)) {
    if (isPlaceholder(user, password)) noise ??= "relleno";
    else if (isLocalHost(authority)) noise = "local";
    else return undefined;
  }
  return noise;
}

function isPlaceholder(user: string, password: string): boolean {
  const value = password.toLowerCase();
  return (
    PLACEHOLDERS.has(value) ||
    value === user.toLowerCase() ||
    VARIABLE_STARTS.some((start) => value.startsWith(start)) ||
    isFiller(value)
  );
}

/** `true` si el valor es un hueco por rellenar: `xxxx`, `****`, `...` o `your-password`. */
function isFiller(value: string): boolean {
  const chars = new Set(value.toLowerCase().replaceAll(/[-_]/g, ""));
  if (chars.size === 1 && ["x", "*", "."].some((char) => chars.has(char))) return true;
  return /^your[a-z_-]+$/i.test(value);
}

/** Este equipo y los dominios reservados para ejemplos (RFC 2606). `db` no: puede ser producción. */
const LOCAL_HOST =
  /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|(?:[\w-]{1,63}\.){0,4}example\.(?:com|net|org))$/i;

function isLocalHost(authority: string): boolean {
  if (/^\[::1\](?::\d{1,5})?$/.test(authority)) return true;
  // Otra `@` o una lista de hosts (`localhost,otro`): el destino real puede ser otro.
  if (/[@,]./.test(authority)) return false;
  const [host = ""] = authority.split(/[:,;)>]/, 1);
  return LOCAL_HOST.test(host);
}

/** Comienzo fijo de cada clave de proveedor; lo que sigue es su parte aleatoria. */
const KEY_PREFIX =
  /^(?:gh[pousr]_|github_pat_|glpat-|AIza|[rs]k_(?:live|test)_|xox[abposr]-|npm_|sk-)/;

/** Líneas tras una cabecera PEM en las que se busca el contenido de la clave. */
const PEM_LOOKAHEAD = 10;

/**
 * `true` si todo lo que tiene esta forma en la línea `index` no puede ser una clave: un hueco por
 * rellenar, un ejemplo de la documentación de AWS, palabras sueltas tras `sk-` (una clase CSS) o
 * una cabecera PEM sin contenido detrás.
 */
export function isFalseKey(shape: SecretShape, lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? "";
  // Una forma puede tener varias expresiones con el mismo id: se miran todas.
  const matches = SECRET_SHAPES.filter((other) => other.id === shape.id).flatMap((other) =>
    Array.from(line.matchAll(new RegExp(other.pattern, "g"))),
  );
  if (matches.length === 0) return false;
  if (shape.id === "private-key") {
    const after = line.slice(matches[0]?.index);
    return ![after, ...lines.slice(index + 1, index + 1 + PEM_LOOKAHEAD)].some(hasKeyContent);
  }
  return matches.every(([value]) => isFalseValue(shape, value));
}

function isFalseValue(shape: SecretShape, value: string): boolean {
  if (shape.id === "aws-access-key") return value.endsWith("EXAMPLE");
  const body = value.replace(KEY_PREFIX, "");
  if (isFiller(body)) return true;
  return shape.id === "sk-api-key" && /^[a-z]{1,20}(?:-[a-z]{1,20})+$/.test(body);
}

/** `true` si el texto tiene una serie larga en base64 con algún dígito, como el cuerpo de un PEM. */
function hasKeyContent(text: string): boolean {
  return (text.match(/[A-Za-z0-9+/]{24,}/g) ?? []).some((run) => /\d/.test(run));
}
