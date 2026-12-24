// Configuración de la API desde variables de entorno (12-factor, ADR-006 y ADR-032).
// Se valida al arrancar: si algo falta o no es válido, la API no arranca. Los errores nombran la
// variable, nunca su valor (puede ser un secreto).

import { DEFAULT_GRAPH_MAX_BYTES, GRAPH_MAX_BYTES_CEILING } from "./domain/limits.ts";

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
  readonly graphMaxBytes: number;
  /** Orígenes de la web que pueden leer la API desde el navegador (ADR-034, D4). */
  readonly corsOrigins: readonly string[];
  /** Proxies de confianza delante de la API (ADR-035, E10): 1 en Cloud Run. */
  readonly trustProxyHops: number;
  /** Login de personas (ADR-053); sin configurar, la API solo acepta tokens. */
  readonly login: LoginConfig | undefined;
}

export interface LoginConfig {
  /** Origen de la web: destino de las redirecciones y `Origin` exigido en los cambios. */
  readonly webOrigin: string;
  readonly workosClientId: string;
  readonly workosApiKey: string;
}

export type Env = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  override name = "ConfigError";
}

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 3000;
const DEFAULT_LOG_LEVEL: LogLevel = "info";
// Un nombre de host o una IPv4/IPv6 literal; nada de esquemas, rutas ni espacios.
const HOST_PATTERN = /^[A-Za-z0-9.:-]{1,253}$/;
const PORT_PATTERN = /^[0-9]{1,5}$/;

function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

function parseHost(value: string | undefined): string {
  if (value === undefined || value === "") return DEFAULT_HOST;
  if (!HOST_PATTERN.test(value)) throw new ConfigError("HOST no es un nombre de host válido");
  return value;
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") return DEFAULT_PORT;
  const port = PORT_PATTERN.test(value) ? Number(value) : Number.NaN;
  if (!(port >= 1 && port <= 65_535)) throw new ConfigError("PORT debe ser un entero de 1 a 65535");
  return port;
}

function parseLogLevel(value: string | undefined): LogLevel {
  if (value === undefined || value === "") return DEFAULT_LOG_LEVEL;
  if (!isLogLevel(value))
    throw new ConfigError(`LOG_LEVEL debe ser uno de: ${LOG_LEVELS.join(", ")}`);
  return value;
}

// Tamaño máximo de un graph.json subido (ADR-033, B4): 5 MiB por defecto, como mucho 50 MiB.
function parseGraphMaxBytes(value: string | undefined): number {
  if (value === undefined || value === "") return DEFAULT_GRAPH_MAX_BYTES;
  const bytes = /^[0-9]{1,9}$/.test(value) ? Number(value) : Number.NaN;
  if (!(bytes >= 1024 && bytes <= GRAPH_MAX_BYTES_CEILING)) {
    throw new ConfigError(
      `GRAPH_MAX_BYTES debe ser un entero de 1024 a ${GRAPH_MAX_BYTES_CEILING}`,
    );
  }
  return bytes;
}

// Orígenes exactos para CORS (ADR-034, D4), separados por comas. Vacío por defecto: sin CORS.
// Cada uno es un origen tal cual (`https://host[:puerto]`), sin ruta ni barra final; http solo en
// localhost. Nada de comodines: un `*` o un patrón abriría la API a cualquier web.
const MAX_CORS_ORIGINS = 10;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isWebOrigin(value: string): boolean {
  if (value.length > 200 || !URL.canParse(value)) return false;
  const url = new URL(value);
  // `URL` admite hosts como `*.example.com`: solo letras, dígitos, puntos y guiones (o IPv6).
  if (url.origin !== value || !/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])$/.test(url.hostname)) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
}

function parseCorsOrigins(value: string | undefined): readonly string[] {
  if (value === undefined || value.trim() === "") return [];
  const origins = value.split(",").map((origin) => origin.trim());
  if (origins.length > MAX_CORS_ORIGINS || !origins.every(isWebOrigin)) {
    throw new ConfigError(
      `CORS_ORIGINS debe ser una lista de hasta ${MAX_CORS_ORIGINS} orígenes exactos ` +
        "(https://host[:puerto]; http solo en localhost), separados por comas",
    );
  }
  return [...new Set(origins)];
}

// Saltos de proxy de confianza (ADR-035, E10). 0 por defecto: no se lee `X-Forwarded-For`. En
// Cloud Run, 1: la IP del cliente es la que añade el frontal de Google, no la que manda el cliente.
const MAX_TRUST_PROXY_HOPS = 3;

function parseTrustProxyHops(value: string | undefined): number {
  if (value === undefined || value === "") return 0;
  const hops = /^[0-9]$/.test(value) ? Number(value) : Number.NaN;
  if (!(hops >= 0 && hops <= MAX_TRUST_PROXY_HOPS)) {
    throw new ConfigError(`TRUST_PROXY_HOPS debe ser un entero de 0 a ${MAX_TRUST_PROXY_HOPS}`);
  }
  return hops;
}

/** Origen de la web. Lo usan el login y los enlaces de invitación de `admin`. */
export function loadWebOrigin(env: Env): string {
  const value = env["WEB_ORIGIN"] ?? "";
  if (!isWebOrigin(value)) {
    throw new ConfigError("WEB_ORIGIN debe ser un origen exacto (https; http solo en localhost)");
  }
  return value;
}

// Login (ADR-053): las tres variables juntas o ninguna.
function parseLogin(env: Env): LoginConfig | undefined {
  const webOrigin = env["WEB_ORIGIN"] ?? "";
  const workosClientId = env["WORKOS_CLIENT_ID"] ?? "";
  const workosApiKey = env["WORKOS_API_KEY"] ?? "";
  if (webOrigin === "" && workosClientId === "" && workosApiKey === "") return undefined;
  if (!/^client_[A-Za-z0-9]{1,100}$/.test(workosClientId)) {
    throw new ConfigError("WORKOS_CLIENT_ID falta o no es válido");
  }
  if (!/^sk_[A-Za-z0-9_]{1,200}$/.test(workosApiKey)) {
    throw new ConfigError("WORKOS_API_KEY falta o no es válida");
  }
  return { webOrigin: loadWebOrigin(env), workosClientId, workosApiKey };
}

export function loadConfig(env: Env): Config {
  return {
    host: parseHost(env["HOST"]),
    port: parsePort(env["PORT"]),
    logLevel: parseLogLevel(env["LOG_LEVEL"]),
    databaseUrl: loadDatabaseUrl(env),
    graphMaxBytes: parseGraphMaxBytes(env["GRAPH_MAX_BYTES"]),
    corsOrigins: parseCorsOrigins(env["CORS_ORIGINS"]),
    trustProxyHops: parseTrustProxyHops(env["TRUST_PROXY_HOPS"]),
    login: parseLogin(env),
  };
}

// Cadena de conexión a Postgres: la usan el servidor, `db:migrate` y `admin`. Sin valor por defecto.
const DATABASE_URL_PATTERN = /^postgres(ql)?:\/\/\S+$/;

export function loadDatabaseUrl(env: Env): string {
  const value = env["DATABASE_URL"];
  if (value === undefined || value === "") throw new ConfigError("falta DATABASE_URL");
  if (!DATABASE_URL_PATTERN.test(value)) {
    throw new ConfigError("DATABASE_URL debe empezar por postgres:// o postgresql://");
  }
  return value;
}
