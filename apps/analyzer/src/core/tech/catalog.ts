/**
 * Catálogo de tecnologías (ADR-013): interfaz propia. Los detectores solo conocen esta interfaz;
 * la implementación con `@specfy/stack-analyser` vive en `stack-analyser.ts` y se puede
 * reemplazar sin tocarlos.
 *
 * Al catálogo solo llegan nombres de dependencias ya filtrados, nunca contenido de archivos.
 */
import { compare } from "../repo/reader.ts";

/**
 * Ecosistemas de los manifiestos de dependencias de una app: npm, PyPI (tarea 3.5), Go (tarea
 * 6A.2, ADR-039) y Composer, RubyGems y crates.io (tarea 6A.3b, ADR-044) y Maven y NuGet (tarea 6A.3c, ADR-045). Las tablas de las
 * lentes (ORM, autenticación) se indexan por este tipo: uno nuevo obliga a completarlas.
 */
export type DependencyEcosystem =
  | "npm"
  | "python"
  | "golang"
  | "php"
  | "ruby"
  | "rust"
  | "maven"
  | "nuget";

/**
 * Ecosistemas soportados: los de dependencias, imágenes Docker y proveedores y recursos de
 * Terraform (tarea 6A.3, ADR-040).
 */
export type Ecosystem = DependencyEcosystem | "docker" | "terraform" | "terraform.resource";

/** Tecnología del catálogo. `key` es estable; `name` es el nombre visible. */
export interface TechInfo {
  key: string;
  name: string;
  /** Categoría del catálogo (ej. `ui_framework`, `db`, `orm`). */
  type: string;
}

/** Tecnología detectada a partir de una dependencia. */
export interface TechMatch extends TechInfo {
  /** Dependencia que la activó (la primera en orden, si hay varias). */
  dependency: string;
}

export interface TechCatalog {
  /** Tecnologías que activan esas dependencias, sin repetir y ordenadas por `key`. */
  fromDependencies(ecosystem: Ecosystem, names: Iterable<string>): TechMatch[];
  /**
   * Tecnologías que delatan esos nombres de variables de entorno, por su prefijo (`STRIPE_KEY` →
   * Stripe). `dependency` es la variable. Solo nombres que pasan `isEnvName` (ADR-040, H2).
   */
  fromEnvNames(names: Iterable<string>): TechMatch[];
  /** Una tecnología por su clave (ej. `nodejs`), si existe en el catálogo. */
  byKey(key: string): TechInfo | undefined;
}

/** Nombres máximos por consulta: acota el trabajo de las expresiones regulares del catálogo. */
export const MAX_DEPENDENCY_NAMES = 2000;

/** Longitud máxima de un nombre de paquete npm. */
export const NPM_NAME_MAX_LENGTH = 214;

/** Reglas de nombres de npm (minúsculas, con scope opcional). */
const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

/** `true` si `name` es un nombre de paquete npm válido. */
export function isNpmName(name: string): boolean {
  return name.length <= NPM_NAME_MAX_LENGTH && NPM_NAME.test(name);
}

/** Longitud máxima de un nombre de imagen Docker (sin etiqueta ni digest). */
export const DOCKER_IMAGE_MAX_LENGTH = 255;

/**
 * Nombre de imagen Docker sin etiqueta ni digest: registro opcional (con puerto) y rutas en
 * minúsculas (ej. `postgres`, `bitnami/postgresql`, `docker.elastic.co/elasticsearch/x`).
 */
const DOCKER_IMAGE =
  /^(?:[a-z0-9.-]+(?::\d{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/;

/** `true` si `name` es un nombre de imagen Docker válido (sin etiqueta ni digest). */
export function isDockerImageName(name: string): boolean {
  return name.length <= DOCKER_IMAGE_MAX_LENGTH && DOCKER_IMAGE.test(name);
}

/** Longitud máxima de un nombre de paquete de PyPI (PyPI no fija una; se acota aquí). */
export const PYTHON_NAME_MAX_LENGTH = 100;

/** Nombre de proyecto de PyPI (PEP 508): letras, números y `._-`, empieza y acaba en alfanumérico. */
const PYTHON_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;

/** `true` si `name` es un nombre de paquete de PyPI válido (PEP 508). */
export function isPythonName(name: string): boolean {
  return name.length <= PYTHON_NAME_MAX_LENGTH && PYTHON_NAME.test(name);
}

/**
 * Forma normalizada de un nombre de PyPI (PEP 503): minúsculas y cada serie de `-`, `_` o `.`
 * convertida en un `-`. `Django`, `django` y `DJANGO` son el mismo paquete; también
 * `sentry_sdk` y `sentry-sdk`.
 */
export function normalizePythonName(name: string): string {
  return name.toLowerCase().replaceAll(/[-_.]+/g, "-");
}

/** Longitud máxima de una ruta de módulo de Go. */
export const GO_MODULE_MAX_LENGTH = 300;

/**
 * Ruta de módulo de Go (`github.com/gin-gonic/gin`, `gorm.io/gorm`, `golang.org/x/net`): un
 * dominio o nombre en minúsculas y segmentos con letras, números y `._~+-`. Sin `..` ni `//`.
 */
const GO_MODULE = /^[a-z0-9][a-z0-9.-]*(?:\/[A-Za-z0-9_~+-][A-Za-z0-9._~+-]*)*$/;

/** `true` si `name` es una ruta de módulo de Go válida. */
export function isGoModulePath(name: string): boolean {
  return name.length <= GO_MODULE_MAX_LENGTH && GO_MODULE.test(name) && !name.includes("..");
}

/**
 * Ruta de un módulo de Go sin su versión mayor (`github.com/jackc/pgx/v5` → `github.com/jackc/pgx`;
 * `gopkg.in/yaml.v3` → `gopkg.in/yaml`). Las tablas propias usan esta forma.
 */
export function goModuleBase(name: string): string {
  return name.replace(/\/v\d+$/, "").replace(/^(gopkg\.in\/[^/]+)\.v\d+$/, "$1");
}

/**
 * Forma con la que se busca una dependencia en las tablas propias de las lentes: en PyPI, el
 * nombre normalizado (PEP 503); en Go, la ruta sin versión mayor; en el resto, tal cual.
 */
export function tableKey(ecosystem: Ecosystem, name: string): string {
  if (ecosystem === "python") return normalizePythonName(name);
  if (ecosystem === "golang") return goModuleBase(name);
  if (ecosystem === "nuget") return name.toLowerCase();
  return name;
}

/**
 * Nombre de variable de entorno (ADR-040, H2): mayúsculas, números y `_`, de 2 a 64 caracteres.
 * Solo el nombre: el valor nunca llega al catálogo.
 */
const ENV_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

/** `true` si `name` es un nombre de variable de entorno válido. */
export function isEnvName(name: string): boolean {
  return ENV_NAME.test(name);
}

/** Proveedor de Terraform con su registro (`registry.terraform.io/hashicorp/aws`). */
const TERRAFORM_PROVIDER =
  /^registry\.terraform\.io\/[a-z0-9][a-z0-9-]{0,63}\/[a-z0-9][a-z0-9-]{0,63}$/;

/** Tipo de recurso de Terraform (`aws_s3_bucket`). */
const TERRAFORM_RESOURCE = /^[a-z][a-z0-9]{0,30}_[a-z0-9_]{1,80}$/;

/** `true` si `name` es un tipo de recurso de Terraform válido. */
export function isTerraformResource(name: string): boolean {
  return TERRAFORM_RESOURCE.test(name);
}

/**
 * Paquete de Composer `vendor/paquete`: la expresión oficial de su esquema, reescrita sin
 * alternativas ambiguas (sin retroceso exponencial). Los paquetes de plataforma (`php`, `ext-*`,
 * `lib-*`) no tienen `/` y no pasan.
 */
const COMPOSER_NAME = /^[a-z0-9]+(?:[_.-][a-z0-9]+)*\/[a-z0-9]+(?:(?:[_.]|--?)[a-z0-9]+)*$/;

/** Longitud máxima de un nombre de paquete de Composer (Packagist no fija una; se acota aquí). */
export const COMPOSER_NAME_MAX_LENGTH = 200;

/** `true` si `name` es un paquete de Composer válido (`laravel/framework`). */
export function isComposerName(name: string): boolean {
  return name.length <= COMPOSER_NAME_MAX_LENGTH && COMPOSER_NAME.test(name);
}

/**
 * Coordenada de Maven `groupId:artifactId` (también la usa Gradle): segmentos con letras,
 * números y `._-`, sin versión.
 */
const MAVEN_COORDINATE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}:[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;

/** `true` si `name` es una coordenada de Maven válida (`org.postgresql:postgresql`). */
export function isMavenCoordinate(name: string): boolean {
  return MAVEN_COORDINATE.test(name);
}

/** Id de un paquete de NuGet: segmentos alfanuméricos separados por `.`, `_` o `-`. */
const NUGET_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*$/;

/** Longitud máxima de un id de NuGet (la de nuget.org). */
export const NUGET_ID_MAX_LENGTH = 100;

/** `true` si `name` es un id de NuGet válido (`Npgsql.EntityFrameworkCore.PostgreSQL`). */
export function isNugetId(name: string): boolean {
  return name.length <= NUGET_ID_MAX_LENGTH && NUGET_ID.test(name);
}

/** Nombre de una gema de Ruby: letras, números y `._-`, empieza por alfanumérico. */
const GEM_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** `true` si `name` es un nombre de gema válido (`rails`, `aws-sdk-s3`). */
export function isGemName(name: string): boolean {
  return GEM_NAME.test(name);
}

/** Nombre de un crate de crates.io: empieza por letra, como mucho 64 caracteres. */
const CRATE_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** `true` si `name` es un nombre de crate válido (`tokio`, `aws-sdk-s3`). */
export function isCrateName(name: string): boolean {
  return CRATE_NAME.test(name);
}

/** `true` si `name` es válido en el ecosistema. */
function isValidName(ecosystem: Ecosystem, name: string): boolean {
  if (ecosystem === "npm") return isNpmName(name);
  if (ecosystem === "docker") return isDockerImageName(name);
  if (ecosystem === "golang") return isGoModulePath(name);
  if (ecosystem === "terraform") return TERRAFORM_PROVIDER.test(name);
  if (ecosystem === "terraform.resource") return isTerraformResource(name);
  if (ecosystem === "php") return isComposerName(name);
  if (ecosystem === "ruby") return isGemName(name);
  if (ecosystem === "rust") return isCrateName(name);
  if (ecosystem === "maven") return isMavenCoordinate(name);
  if (ecosystem === "nuget") return isNugetId(name);
  return isPythonName(name);
}

/**
 * Prepara la entrada del catálogo: descarta nombres no válidos, quita repetidos, ordena (para que
 * el resultado no dependa del orden del manifiesto) y recorta a `MAX_DEPENDENCY_NAMES`. Los
 * nombres de PyPI salen normalizados (PEP 503).
 */
export function sanitizeDependencyNames(ecosystem: Ecosystem, names: Iterable<string>): string[] {
  const valid = new Set<string>();
  for (const name of names) {
    if (!isValidName(ecosystem, name)) continue;
    valid.add(ecosystem === "python" ? normalizePythonName(name) : name);
  }
  return [...valid].toSorted(compare).slice(0, MAX_DEPENDENCY_NAMES);
}
