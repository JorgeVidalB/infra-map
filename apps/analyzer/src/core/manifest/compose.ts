/**
 * Parser de archivos docker-compose (tarea 3.4, ADR-016). Entrada no confiable (ADR-009):
 * - YAML con `parseYaml` (esquema `core`, sin tags propios, alias acotados).
 * - De cada servicio solo se leen `image`, `build`, `ports`, `depends_on` y `links`. Nunca
 *   `environment`, `env_file`, `secrets`, `command` ni `labels`: ahí viven las credenciales.
 * - Todo valor que llega al grafo pasa por un formato estricto; lo demás se descarta.
 */
import { isSafeName } from "@infra-map/override/secrets";
import { parseYaml } from "@infra-map/override/yaml";

/** Servicios máximos por archivo; el resto se ignora. */
export const MAX_SERVICES = 500;
/** Puertos máximos por servicio. */
export const MAX_PORTS = 20;
/** Dependencias máximas por servicio. */
export const MAX_DEPENDENCIES = 100;

/** Nombre de servicio según la especificación de Compose. */
const SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;

/**
 * Nombre de servicio que puede llegar al grafo (id y nombre del nodo): formato de Compose y sin
 * forma de secreto (3.8, P1). Un token `ghp_…` cumple el formato de Compose.
 */
function isServiceName(name: string): boolean {
  return SERVICE_NAME.test(name) && isSafeName(name);
}

export interface ComposeService {
  /** `image` tal cual (puede llevar etiqueta, digest o variables). */
  image?: string;
  /** Carpeta de `build` (relativa al archivo), si es local. */
  buildContext?: string;
  /** `build.dockerfile` (relativo al contexto), si es una ruta local. Nunca llega al grafo. */
  dockerfile?: string;
  /** Puertos ya normalizados (ej. `8080→80`, `5432`, `53→53/udp`). */
  ports: string[];
  /** Servicios de `depends_on` y `links`, con la clave de origen. */
  dependsOn: { service: string; via: "depends_on" | "links" }[];
}

/** Los servicios del archivo (nombre → servicio), o `undefined` si no es un compose válido. */
export function parseCompose(text: string): Map<string, ComposeService> | undefined {
  const document = parseYaml(text);
  if (!isRecord(document)) return undefined;
  const services = own(document, "services");
  if (!isRecord(services)) return undefined;

  const result = new Map<string, ComposeService>();
  for (const [name, raw] of Object.entries(services).slice(0, MAX_SERVICES)) {
    if (!isServiceName(name)) continue;
    // Un servicio vacío (`db:`) es válido en Compose; se trata como objeto vacío.
    const spec = raw === null ? {} : raw;
    if (!isRecord(spec)) continue;
    const image = own(spec, "image");
    const build = own(spec, "build");
    const buildContext = parseBuild(build);
    const dockerfile = buildContext === undefined ? undefined : parseDockerfile(build);
    result.set(name, {
      ...(typeof image === "string" ? { image } : {}),
      ...(buildContext === undefined ? {} : { buildContext }),
      ...(dockerfile === undefined ? {} : { dockerfile }),
      ports: parsePorts(own(spec, "ports")),
      dependsOn: [
        ...serviceNames(own(spec, "depends_on")).map((s) => ({
          service: s,
          via: "depends_on" as const,
        })),
        ...linkNames(own(spec, "links")).map((s) => ({ service: s, via: "links" as const })),
      ].slice(0, MAX_DEPENDENCIES),
    });
  }
  return result;
}

/** `build: ruta` o `build: { context }` (por defecto `.`). Las URLs y `git@` no son locales. */
function parseBuild(value: unknown): string | undefined {
  let context: unknown;
  if (typeof value === "string") context = value;
  else if (isRecord(value)) context = own(value, "context") ?? ".";
  else return undefined;
  if (typeof context !== "string" || context.length === 0 || context.length > 1000)
    return undefined;
  return isLocalPath(context) ? context : undefined;
}

/**
 * `build.dockerfile` si es una ruta local (ej. `backend/Dockerfile`). Solo sirve para saber de qué
 * carpeta es el servicio (ADR-016, nota 2026-12-11); el archivo no se lee.
 */
function parseDockerfile(build: unknown): string | undefined {
  if (!isRecord(build)) return undefined;
  const dockerfile = own(build, "dockerfile");
  if (typeof dockerfile !== "string" || dockerfile.length === 0 || dockerfile.length > 1000) {
    return undefined;
  }
  return isLocalPath(dockerfile) ? dockerfile : undefined;
}

/** Remotos (`https://…`, `git@host:repo`) o con variables: no son una ruta del repo. */
function isLocalPath(value: string): boolean {
  return !value.includes(":") && !value.includes("${");
}

/** `depends_on` como lista de nombres o como objeto `nombre → { condition }`. */
function serviceNames(value: unknown): string[] {
  const names = Array.isArray(value) ? value : isRecord(value) ? Object.keys(value) : [];
  return names.filter((n): n is string => typeof n === "string" && isServiceName(n));
}

/** `links`: `servicio` o `servicio:alias`. */
function linkNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((l): l is string => typeof l === "string")
    .map((l) => l.split(":")[0] ?? "")
    .filter((n) => isServiceName(n));
}

const PORT = String.raw`\d{1,5}(?:-\d{1,5})?`;
/** Sintaxis corta: `[ip:][publicado:]destino[/protocolo]`. La IP se valida, pero no se copia. */
const SHORT_PORT = new RegExp(
  String.raw`^(?:(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9A-Fa-f:]{2,39}\]):)?(?:(${PORT}):)?(${PORT})(?:/(tcp|udp|sctp))?$`,
);

/** Puertos en sintaxis corta (texto o número) o larga (`{ target, published, protocol }`). */
function parsePorts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ports: string[] = [];
  for (const entry of value) {
    const port = parsePort(entry);
    if (port !== undefined && !ports.includes(port)) ports.push(port);
    if (ports.length >= MAX_PORTS) break;
  }
  return ports;
}

function parsePort(entry: unknown): string | undefined {
  if (typeof entry === "number")
    return Number.isSafeInteger(entry) ? formatPort(undefined, String(entry)) : undefined;
  if (typeof entry === "string") {
    const match = SHORT_PORT.exec(entry.trim());
    return match?.[2] ? formatPort(match[1], match[2], match[3]) : undefined;
  }
  if (!isRecord(entry)) return undefined;
  const target = own(entry, "target");
  const published = own(entry, "published");
  const protocol = own(entry, "protocol");
  const targetText = typeof target === "number" || typeof target === "string" ? String(target) : "";
  const publishedText =
    typeof published === "number" || typeof published === "string" ? String(published) : undefined;
  if (!new RegExp(`^${PORT}$`).test(targetText)) return undefined;
  if (publishedText !== undefined && !new RegExp(`^${PORT}$`).test(publishedText)) return undefined;
  const proto = protocol === "udp" || protocol === "sctp" ? protocol : undefined;
  return formatPort(publishedText, targetText, proto);
}

/** `publicado→destino/protocolo`; sin publicar, solo el destino. */
function formatPort(
  published: string | undefined,
  target: string,
  protocol?: string,
): string | undefined {
  if (![published, target].every((p) => p === undefined || validRange(p))) return undefined;
  const base = published === undefined ? target : `${published}→${target}`;
  return protocol && protocol !== "tcp" ? `${base}/${protocol}` : base;
}

/** Puertos entre 1 y 65535 y rangos crecientes. */
function validRange(text: string): boolean {
  const [from, to] = text.split("-").map(Number);
  return isPort(from) && (to === undefined || (isPort(to) && to >= (from ?? 0)));
}

function isPort(n: number | undefined): boolean {
  return n !== undefined && Number.isInteger(n) && n >= 1 && n <= 65_535;
}

/**
 * Normaliza `image` para el catálogo. Devuelve el nombre completo sin etiqueta ni digest
 * (`ghcr.io/org/app`), el nombre corto sin registro ni `library/` (`postgres`) y la etiqueta.
 * `undefined` si lleva variables (`${VAR}`) o no tiene forma de imagen.
 */
export function normalizeImage(
  image: string,
): { full: string; short: string; tag?: string } | undefined {
  const value = image.trim();
  if (value.length === 0 || value.length > 512 || value.includes("$")) return undefined;
  const [withoutDigest = ""] = value.split("@");
  const slash = withoutDigest.lastIndexOf("/");
  const colon = withoutDigest.lastIndexOf(":");
  const hasTag = colon > slash;
  const full = (hasTag ? withoutDigest.slice(0, colon) : withoutDigest).toLowerCase();
  const tag = hasTag ? withoutDigest.slice(colon + 1) : undefined;
  const parts = full.split("/");
  // Primer segmento con `.`, `:` o `localhost`: es un registro.
  const first = parts[0] ?? "";
  if (parts.length > 1 && (first.includes(".") || first.includes(":") || first === "localhost")) {
    parts.shift();
  }
  if (parts[0] === "library" && parts.length > 1) parts.shift();
  const short = parts.join("/");
  if (full.length === 0 || short.length === 0) return undefined;
  return tag === undefined || tag.length === 0 ? { full, short } : { full, short, tag };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
