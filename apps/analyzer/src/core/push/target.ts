/**
 * Destino de `infra-map push` (ADR-033, B11): URL de la API, workspace, proyecto y token.
 * Todo llega del usuario o del entorno y se valida con formatos estrictos antes de usarse.
 * Los mensajes de error nunca citan el token.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN = /^im_[A-Za-z0-9_-]{43}$/;
/** Hosts locales en los que se admite http (desarrollo). `URL` pone el IPv6 entre corchetes. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_API_URL = 2048;

export const DEFAULT_PUSH_TIMEOUT_SECONDS = 30;
export const MAX_PUSH_TIMEOUT_SECONDS = 600;

export interface PushTargetInput {
  api?: string | undefined;
  workspace?: string | undefined;
  project?: string | undefined;
  token?: string | undefined;
  timeoutSeconds?: number | undefined;
}

export interface PushTarget {
  /** URL completa del endpoint de subida, construida con ids ya validados. */
  url: URL;
  token: string;
  timeoutMs: number;
}

/** Error de configuración: el mensaje es fijo o cita solo el nombre de la opción. */
export class PushConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PushConfigError";
  }
}

export function resolvePushTarget(input: PushTargetInput): PushTarget {
  const base = parseApiUrl(input.api);
  const workspace = parseUuid(input.workspace, "--workspace (o INFRA_MAP_WORKSPACE)");
  const project = parseUuid(input.project, "--project (o INFRA_MAP_PROJECT)");
  const token = input.token;
  if (token === undefined || token === "") {
    throw new PushConfigError("falta el token: defínelo en la variable INFRA_MAP_TOKEN");
  }
  if (!TOKEN.test(token)) {
    throw new PushConfigError("INFRA_MAP_TOKEN no tiene el formato de un token de Infra Map");
  }
  const seconds = input.timeoutSeconds ?? DEFAULT_PUSH_TIMEOUT_SECONDS;
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_PUSH_TIMEOUT_SECONDS) {
    throw new PushConfigError(`--timeout debe estar entre 1 y ${MAX_PUSH_TIMEOUT_SECONDS}`);
  }
  const prefix = base.pathname.replace(/\/+$/, "");
  const url = new URL(
    `${prefix}/v1/workspaces/${workspace}/projects/${project}/analyses`,
    base.origin,
  );
  return { url, token, timeoutMs: seconds * 1000 };
}

function parseApiUrl(value: string | undefined): URL {
  if (value === undefined || value === "") {
    throw new PushConfigError("falta la URL de la API: usa --api o INFRA_MAP_API");
  }
  if (value.length > MAX_API_URL || !URL.canParse(value)) {
    throw new PushConfigError("--api no es una URL válida");
  }
  const url = new URL(value);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) {
    throw new PushConfigError("--api debe usar https (http solo para localhost)");
  }
  if (url.username !== "" || url.password !== "") {
    throw new PushConfigError("--api no puede llevar usuario ni contraseña");
  }
  if (url.search !== "" || url.hash !== "") {
    throw new PushConfigError("--api no puede llevar query ni fragmento");
  }
  return url;
}

function parseUuid(value: string | undefined, option: string): string {
  if (value === undefined || value === "") throw new PushConfigError(`falta ${option}`);
  const id = value.toLowerCase();
  if (!UUID.test(id)) throw new PushConfigError(`${option} debe ser un UUID`);
  return id;
}
