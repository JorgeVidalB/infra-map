/**
 * Origen de la API (ADR-034, D3). Se fija en el build con `VITE_API_ORIGIN` y se añade tal cual a
 * `connect-src` de la CSP. Lo usan `vite.config.ts` (que hace fallar el build si no es válido) y
 * la web. Sin dependencias del navegador.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** `URL` admite hosts como `*.example.com`: solo letras, dígitos, puntos y guiones (o IPv6). */
const HOSTNAME = /^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])$/;

/**
 * `true` si `value` es un origen exacto (`https://host[:puerto]`, sin ruta, query ni barra final;
 * http solo en localhost). Lo que entra en la CSP no puede llevar espacios, comodines ni `;`.
 */
export function isApiOrigin(value: string): boolean {
  if (value.length > 200 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.origin !== value || !HOSTNAME.test(url.hostname)) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
}

/** Lee la variable del build: vacía o ausente es "sin API"; un valor inválido lanza. */
export function parseApiOrigin(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (!isApiOrigin(value)) {
    throw new Error(
      "VITE_API_ORIGIN debe ser un origen exacto (https://host[:puerto]; http solo en localhost)",
    );
  }
  return value;
}

/** Añade el origen de la API a `connect-src` de una CSP. El resto de la política no cambia. */
export function withApiOrigin(csp: string, origin: string | undefined): string {
  if (origin === undefined) return csp;
  if (!isApiOrigin(origin)) throw new Error("origen de la API no válido");
  const directives = csp.split(";").map((directive) => directive.trim());
  const index = directives.findIndex((directive) => directive.startsWith("connect-src "));
  if (index === -1) throw new Error("la CSP no tiene connect-src");
  directives[index] = `${directives[index]} ${origin}`;
  return directives.join("; ");
}
