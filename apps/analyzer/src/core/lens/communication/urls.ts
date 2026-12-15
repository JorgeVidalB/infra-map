/**
 * Normalización de URLs y rutas encontradas en el código (ADR-028, L6). Es lo único que deja
 * llegar texto del código al grafo, así que todo pasa por un formato estricto:
 *
 * - Esquemas `http`, `https`, `ws` y `wss`, o rutas que empiezan por `/`.
 * - Se quitan las credenciales (`usuario:clave@`), la query string y el fragmento: pueden llevar
 *   tokens.
 * - Host en minúsculas, con letras, dígitos, `-` y `.`; puerto de 1–5 dígitos. Sin IPv6.
 * - Ruta con `A-Za-z0-9._~/{}:-`; lo que el código calcula (`${id}`, `{id}`) llega como `{}`.
 * - Se descarta entera si tiene forma de secreto o una serie aleatoria larga.
 *
 * Recorrido lineal; las expresiones no tienen cuantificadores anidados.
 */
import { hasRandomRun, looksLikeSecret } from "../../secrets.ts";

export type Scheme = "http" | "https" | "ws" | "wss";

export type Target =
  /** Ruta sin host conocido (`/users/{}`). */
  | { kind: "path"; path: string }
  /** URL con host: `host` sin puerto (para resolver el nodo) y `text` completa (para mostrar). */
  | { kind: "url"; scheme: Scheme; host: string; text: string };

/** Marcador de lo que el código calcula en tiempo de ejecución. */
export const DYNAMIC = "{}";

const MAX_INPUT = 2000;
const MAX_TEXT = 200;
const MAX_HOST = 253;
const SCHEME = /^(https?|wss?):\/\//i;
const PATH = /^\/[A-Za-z0-9._~/{}:-]*$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PORT = /^[0-9]{1,5}$/;
const IPV4 = /^[0-9]{1,3}(?:\.[0-9]{1,3}){3}$/;

/** Convierte el texto de un literal (con `{}` en lo calculado) en un destino, o `undefined`. */
export function normalizeTarget(raw: string): Target | undefined {
  if (raw.length > MAX_INPUT) return undefined;
  // `${API}/users`: base desconocida, ruta conocida.
  if (raw.startsWith(DYNAMIC)) return pathTarget(raw.slice(DYNAMIC.length));
  if (raw.startsWith("/")) return pathTarget(raw);

  const scheme = SCHEME.exec(raw)?.[1]?.toLowerCase() as Scheme | undefined;
  if (scheme === undefined) return undefined;
  const rest = raw.slice(scheme.length + 3);
  const end = firstIndex(rest, "/?#");
  const authority = rest.slice(0, end);
  const tail = cutQuery(rest.slice(end));
  // Host calculado (`http://${HOST}/api`): queda la ruta.
  if (authority.includes("{")) return tail.startsWith("/") ? pathTarget(tail) : undefined;

  const hostPort = authority.slice(authority.lastIndexOf("@") + 1).toLowerCase();
  const colon = hostPort.indexOf(":");
  const host = colon === -1 ? hostPort : hostPort.slice(0, colon);
  const port = colon === -1 ? undefined : hostPort.slice(colon + 1);
  if (!validHost(host) || (port !== undefined && !PORT.test(port))) return undefined;
  if (tail !== "" && !PATH.test(tail)) return undefined;

  const text = `${scheme}://${host}${port === undefined ? "" : `:${port}`}${tail}`;
  return safeText(text) ? { kind: "url", scheme, host, text } : undefined;
}

/** `true` si el host es de un servicio externo real: con dominio, sin IP ni nombres reservados. */
export function isExternalHost(host: string): boolean {
  if (!host.includes(".") || IPV4.test(host)) return false;
  const labels = host.split(".");
  const tld = labels.at(-1) ?? "";
  if (RESERVED_TLDS.has(tld)) return false;
  const domain = labels.slice(-2).join(".");
  return !EXAMPLE_DOMAINS.has(domain);
}

/** TLD reservados o de red local (RFC 2606, RFC 6761, RFC 6762). */
const RESERVED_TLDS: ReadonlySet<string> = new Set([
  "example",
  "internal",
  "invalid",
  "local",
  "localhost",
  "test",
]);
const EXAMPLE_DOMAINS: ReadonlySet<string> = new Set(["example.com", "example.net", "example.org"]);

function pathTarget(raw: string): Target | undefined {
  const path = cutQuery(raw);
  if (path.startsWith("//") || !PATH.test(path) || !safeText(path)) return undefined;
  return { kind: "path", path };
}

function validHost(host: string): boolean {
  if (host === "" || host.length > MAX_HOST) return false;
  return host.split(".").every((label) => HOST_LABEL.test(label));
}

function safeText(text: string): boolean {
  return text.length <= MAX_TEXT && !looksLikeSecret(text) && !hasRandomRun(text);
}

function cutQuery(text: string): string {
  return text.slice(0, firstIndex(text, "?#"));
}

function firstIndex(text: string, chars: string): number {
  for (let i = 0; i < text.length; i++) if (chars.includes(text.charAt(i))) return i;
  return text.length;
}
