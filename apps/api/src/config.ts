// Configuración de la API desde variables de entorno (12-factor, ADR-006 y ADR-032).
// Se valida al arrancar: si algo falta o no es válido, la API no arranca. Los errores nombran la
// variable, nunca su valor (puede ser un secreto).

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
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

export function loadConfig(env: Env): Config {
  return {
    host: parseHost(env["HOST"]),
    port: parsePort(env["PORT"]),
    logLevel: parseLogLevel(env["LOG_LEVEL"]),
  };
}

// Cadena de conexión a Postgres. Solo la usa por ahora `db:migrate`; el servidor la leerá en la 6.2.
const DATABASE_URL_PATTERN = /^postgres(ql)?:\/\/\S+$/;

export function loadDatabaseUrl(env: Env): string {
  const value = env["DATABASE_URL"];
  if (value === undefined || value === "") throw new ConfigError("falta DATABASE_URL");
  if (!DATABASE_URL_PATTERN.test(value)) {
    throw new ConfigError("DATABASE_URL debe empezar por postgres:// o postgresql://");
  }
  return value;
}
