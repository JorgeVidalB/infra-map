// Configuración de la API desde variables de entorno (12-factor, ADR-006 y ADR-032).
// Se valida al arrancar: si algo falta o no es válido, la API no arranca. Los errores nombran la
// variable, nunca su valor (puede ser un secreto).

import path from "node:path";

import { SECRET_PATTERN } from "./auth/secret.ts";
import {
  DEFAULT_GRAPH_MAX_BYTES,
  DEFAULT_REFRESH_MINUTES,
  GRAPH_MAX_BYTES_CEILING,
  REFRESH_MINUTES_CEILING,
} from "./domain/limits.ts";

export const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface Config {
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
  readonly graphMaxBytes: number;
  /** Proxies de confianza delante de la API (ADR-035, E10): 1 en Cloud Run. */
  readonly trustProxyHops: number;
  /** Claves con las que se identifica el Worker de la web (ADR-058, P2); en local, ninguna. */
  readonly gatewayKeys: readonly string[];
  /** Login de personas (ADR-053); sin configurar, la API solo acepta tokens. */
  readonly login: LoginConfig | undefined;
  /** GitHub App (ADR-055); sin configurar, no se pueden conectar repositorios. */
  readonly github: GithubConfig | undefined;
  /** GitHub App que propone cambios (ADR-060); sin configurar, el mapa no se edita. */
  readonly editor: EditorConfig | undefined;
  /** Análisis en segundo plano (ADR-056); sin configurar, los mapas solo se suben. */
  readonly jobs: JobsConfig | undefined;
}

export interface JobsConfig {
  /** Archivo con la clave privada de la GitHub App. */
  readonly privateKeyFile: string;
  readonly launcher: LocalJobs | CloudJobs;
  /** Cada cuántos minutos se busca código nuevo (ADR-057); 0, nunca. */
  readonly refreshMinutes: number;
}

export interface LocalJobs {
  readonly kind: "local";
  /** Programa del proceso de análisis, ya construido. */
  readonly workerPath: string;
}

/** Un Cloud Run Job por análisis (ADR-058, P3 y P4). */
export interface CloudJobs {
  readonly kind: "cloud";
  /** `projects/<proyecto>/locations/<región>/jobs/<nombre>`. */
  readonly job: string;
  /** Correo de la cuenta de servicio de los análisis. */
  readonly account: string;
  /** Para quién deben ser sus tokens de identidad: el origen de la web. */
  readonly audience: string;
  /** Cola de Cloud Tasks (P5): `projects/<proyecto>/locations/<región>/queues/<nombre>`. */
  readonly queue: string;
  /** Correo de la cuenta de servicio de las tareas. */
  readonly tasksAccount: string;
  /** Origen de esta API en Cloud Run, sin barra final. */
  readonly apiUrl: string;
}

export interface GithubConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Nombre de la app en su dirección: `github.com/apps/<slug>`. */
  readonly slug: string;
  /** Firma de los avisos de GitHub (ADR-057); sin ella no se reciben. */
  readonly webhookSecret?: string | undefined;
}

export interface EditorConfig extends Omit<GithubConfig, "webhookSecret"> {
  /** Archivo con su clave privada. */
  readonly privateKeyFile: string;
}

export interface LoginConfig {
  /** Origen de la web: su dominio es el de las llaves, y es el `Origin` exigido en los cambios. */
  readonly webOrigin: string;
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

// Un origen exacto (`https://host[:puerto]`), sin ruta, barra final ni comodines; http solo en
// localhost.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isWebOrigin(value: string): boolean {
  if (value.length > 200 || !URL.canParse(value)) return false;
  const url = new URL(value);
  // `URL` admite hosts como `*.example.com`: solo letras, dígitos, puntos y guiones (o IPv6).
  if (url.origin !== value || !/^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])$/.test(url.hostname)) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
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

// Claves del Worker: una, o dos mientras se cambia. Las publicadas en internet son obligatorias: sin
// ellas se podría llamar a la API sin pasar por la web, e inventar la IP del límite de peticiones.
function parseGatewayKeys(
  value: string | undefined,
  login: LoginConfig | undefined,
): readonly string[] {
  if (value === undefined || value === "") {
    if (login?.webOrigin.startsWith("https:")) {
      throw new ConfigError("WEB_ORIGIN con https exige GATEWAY_KEYS");
    }
    return [];
  }
  const keys = value.split(",");
  if (keys.length > 2 || !keys.every((key) => SECRET_PATTERN.test(key))) {
    throw new ConfigError(
      "GATEWAY_KEYS debe tener una o dos claves de 32 bytes en base64url, con coma",
    );
  }
  return keys;
}

/** Origen de la web. Lo usan el login y los enlaces de invitación de `admin`. */
export function loadWebOrigin(env: Env): string {
  const value = env["WEB_ORIGIN"] ?? "";
  if (!isWebOrigin(value)) {
    throw new ConfigError("WEB_ORIGIN debe ser un origen exacto (https; http solo en localhost)");
  }
  return value;
}

// Login (ADR-054): basta el origen de la web. Las llaves de acceso quedan ligadas a su dominio, y
// WebAuthn no admite una IP: en local, `localhost`.
function parseLogin(env: Env): LoginConfig | undefined {
  if ((env["WEB_ORIGIN"] ?? "") === "") return undefined;
  const webOrigin = loadWebOrigin(env);
  const { hostname } = new URL(webOrigin);
  if (hostname.startsWith("[") || /^[0-9.]+$/.test(hostname)) {
    throw new ConfigError("WEB_ORIGIN debe usar un dominio o localhost, no una IP");
  }
  return { webOrigin };
}

// GitHub App (ADR-055): las tres variables o ninguna. Conectar exige la sesión de un dueño, así que
// también hace falta el login.
const APP_PATTERNS = {
  CLIENT_ID: /^[A-Za-z0-9._-]{1,100}$/,
  CLIENT_SECRET: /^[A-Za-z0-9_-]{20,255}$/,
  SLUG: /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/,
} as const;

type AppVariable = keyof typeof APP_PATTERNS;

function readApp(env: Env, prefix: string): Omit<GithubConfig, "webhookSecret"> | undefined {
  const names = Object.keys(APP_PATTERNS) as AppVariable[];
  if (names.every((name) => (env[`${prefix}_${name}`] ?? "") === "")) return undefined;
  const read = (name: AppVariable): string => {
    const value = env[`${prefix}_${name}`] ?? "";
    if (!APP_PATTERNS[name].test(value)) {
      throw new ConfigError(`${prefix}_${name} falta o no tiene un formato válido`);
    }
    return value;
  };
  return { clientId: read("CLIENT_ID"), clientSecret: read("CLIENT_SECRET"), slug: read("SLUG") };
}

// Opcional: en local GitHub no puede llamar. Un secreto corto se podría adivinar.
function parseWebhookSecret(env: Env): Pick<GithubConfig, "webhookSecret"> {
  const value = env["GITHUB_APP_WEBHOOK_SECRET"] ?? "";
  if (value === "") return {};
  if (!/^[\x21-\x7e]{32,255}$/.test(value)) {
    throw new ConfigError(
      "GITHUB_APP_WEBHOOK_SECRET debe tener de 32 a 255 caracteres, sin espacios",
    );
  }
  return { webhookSecret: value };
}

function parseGithub(env: Env, login: LoginConfig | undefined): GithubConfig | undefined {
  const app = readApp(env, "GITHUB_APP");
  if (app === undefined) return undefined;
  if (login === undefined) throw new ConfigError("GITHUB_APP_CLIENT_ID exige WEB_ORIGIN");
  return { ...app, ...parseWebhookSecret(env) };
}

// La app que propone cambios (ADR-060) es otra, con su propia clave: la que lee no puede escribir.
function parseEditor(env: Env, github: GithubConfig | undefined): EditorConfig | undefined {
  const app = readApp(env, "GITHUB_EDITOR");
  if (app === undefined) return undefined;
  if (github === undefined) {
    throw new ConfigError("GITHUB_EDITOR_CLIENT_ID exige GITHUB_APP_CLIENT_ID");
  }
  if (app.clientId === github.clientId) {
    throw new ConfigError("GITHUB_EDITOR_CLIENT_ID debe ser de otra app, no la que lee");
  }
  return { ...app, privateKeyFile: readPath(env, "GITHUB_EDITOR_PRIVATE_KEY_FILE") };
}

function parseRefreshMinutes(value: string | undefined): number {
  if (value === undefined || value === "") return DEFAULT_REFRESH_MINUTES;
  const minutes = /^[0-9]{1,4}$/.test(value) ? Number(value) : Number.NaN;
  if (!(minutes <= REFRESH_MINUTES_CEILING)) {
    throw new ConfigError(
      `ANALYSIS_REFRESH_MINUTES debe ser un entero de 0 a ${REFRESH_MINUTES_CEILING}`,
    );
  }
  return minutes;
}

function readPath(env: Env, name: string): string {
  const value = env[name] ?? "";
  if (!path.isAbsolute(value)) throw new ConfigError(`${name} debe ser una ruta absoluta`);
  return value;
}

const JOB_PATTERN =
  /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/locations\/[a-z0-9-]{1,40}\/jobs\/[a-z][a-z0-9-]{0,48}$/;
const ACCOUNT_PATTERN =
  /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

// En esta máquina (`ANALYSIS_WORKER_PATH`) o en Cloud Run (`ANALYSIS_JOB` y su cuenta), no las dos.
const QUEUE_PATTERN =
  /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/locations\/[a-z0-9-]{1,40}\/queues\/[A-Za-z0-9-]{1,100}$/;
const API_URL_PATTERN = /^https:\/\/[a-z0-9.-]{1,200}\.run\.app$/;

function parseLauncher(env: Env, audience: string): LocalJobs | CloudJobs {
  const [job, account] = [env["ANALYSIS_JOB"] ?? "", env["ANALYSIS_JOB_ACCOUNT"] ?? ""];
  if (job === "" && account === "") {
    return { kind: "local", workerPath: readPath(env, "ANALYSIS_WORKER_PATH") };
  }
  if ((env["ANALYSIS_WORKER_PATH"] ?? "") !== "") {
    throw new ConfigError("ANALYSIS_WORKER_PATH y ANALYSIS_JOB no pueden ir juntas");
  }
  if (!JOB_PATTERN.test(job)) {
    throw new ConfigError("ANALYSIS_JOB debe ser projects/…/locations/…/jobs/…");
  }
  if (!ACCOUNT_PATTERN.test(account)) {
    throw new ConfigError("ANALYSIS_JOB_ACCOUNT debe ser el correo de una cuenta de servicio");
  }
  const queue = env["TASKS_QUEUE"] ?? "";
  if (!QUEUE_PATTERN.test(queue)) {
    throw new ConfigError("TASKS_QUEUE debe ser projects/…/locations/…/queues/…");
  }
  const tasksAccount = env["TASKS_ACCOUNT"] ?? "";
  if (!ACCOUNT_PATTERN.test(tasksAccount) || tasksAccount === account) {
    throw new ConfigError("TASKS_ACCOUNT debe ser el correo de otra cuenta de servicio");
  }
  const apiUrl = env["API_URL"] ?? "";
  if (!API_URL_PATTERN.test(apiUrl)) {
    throw new ConfigError("API_URL debe ser el origen https de Cloud Run, sin barra final");
  }
  return { kind: "cloud", job, account, audience, queue, tasksAccount, apiUrl };
}

// Análisis en segundo plano (ADR-056): la clave de la app y dónde corren, o nada. De la clave solo se
// guarda la ruta; se lee al arrancar.
function parseJobs(
  env: Env,
  login: LoginConfig | undefined,
  github: GithubConfig | undefined,
): JobsConfig | undefined {
  const names = [
    "GITHUB_APP_PRIVATE_KEY_FILE",
    "ANALYSIS_WORKER_PATH",
    "ANALYSIS_JOB",
    "ANALYSIS_JOB_ACCOUNT",
  ] as const;
  if (names.every((name) => (env[name] ?? "") === "")) return undefined;
  if (login === undefined || github === undefined)
    throw new ConfigError(`${names[0]} exige GITHUB_APP_CLIENT_ID`);
  return {
    privateKeyFile: readPath(env, names[0]),
    launcher: parseLauncher(env, login.webOrigin),
    refreshMinutes: parseRefreshMinutes(env["ANALYSIS_REFRESH_MINUTES"]),
  };
}

export function loadConfig(env: Env): Config {
  const login = parseLogin(env);
  const github = parseGithub(env, login);
  return {
    host: parseHost(env["HOST"]),
    port: parsePort(env["PORT"]),
    logLevel: parseLogLevel(env["LOG_LEVEL"]),
    databaseUrl: loadDatabaseUrl(env),
    graphMaxBytes: parseGraphMaxBytes(env["GRAPH_MAX_BYTES"]),
    trustProxyHops: parseTrustProxyHops(env["TRUST_PROXY_HOPS"]),
    gatewayKeys: parseGatewayKeys(env["GATEWAY_KEYS"], login),
    login,
    github,
    editor: parseEditor(env, github),
    jobs: parseJobs(env, login, github),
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
