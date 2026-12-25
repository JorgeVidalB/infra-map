/**
 * Manifiestos Python (tarea 3.5, ADR-017): `requirements*.txt` y `pyproject.toml`.
 *
 * Son entrada no confiable (ADR-009). Un `requirements.txt` puede llevar índices privados con
 * credenciales (`--index-url https://usuario:token@…`) y dependencias por URL. Reglas:
 * - De cada requisito solo salen el nombre (PEP 508) y una versión simple (PEP 440).
 * - Las líneas de opciones (`-r`, `-c`, `-e`, `--index-url`…), las rutas y las URLs se ignoran.
 * - En `pyproject.toml` nunca se leen `[[tool.poetry.source]]` ni los valores `git`, `url` o
 *   `path` de una dependencia: solo su nombre.
 *
 * Las dependencias se guardan por su nombre normalizado (PEP 503), con su versión si es simple.
 */
import { compare } from "../repo/reader.ts";
import { isSafeName } from "@infra-map/override/secrets";
import { isPythonName, normalizePythonName } from "../tech/catalog.ts";
import { safeVersion } from "@infra-map/override/version";
import { parseToml } from "./toml.ts";

/** Nombre normalizado → versión simple (o `undefined`). */
export type PythonDependencies = ReadonlyMap<string, string | undefined>;

export interface PythonManifest {
  /** Nombre del proyecto, solo si es un nombre de PyPI válido y en minúsculas (`isSafeProjectName`). */
  name?: string;
  /** Dependencias de ejecución. */
  runtime: PythonDependencies;
  /** Dependencias de desarrollo (tests, lint, docs…): aportan tecnologías, no deciden el tipo. */
  dev: PythonDependencies;
  /** `true` si declara un proyecto (`[project]` o `[tool.poetry]`), aunque no tenga dependencias. */
  isProject: boolean;
  /** `true` si usa Poetry (`[tool.poetry]`). */
  usesPoetry: boolean;
  /** `true` si es la raíz de un workspace de uv (`[tool.uv.workspace]`). */
  isUvWorkspace: boolean;
}

/** `requirements.txt` y variantes (`requirements-dev.txt`, `requirements_prod.txt`…). */
const REQUIREMENTS_FILE = /^requirements(?:[-_.][A-Za-z0-9_.-]{1,50})?\.txt$/;

/** `true` si el nombre es un `requirements.txt` o una variante (`requirements-dev.txt`). */
export function isRequirementsFile(name: string): boolean {
  return REQUIREMENTS_FILE.test(name);
}

/** Líneas físicas máximas de un `requirements.txt` que se procesan. */
export const MAX_REQUIREMENT_LINES = 5000;
/** Longitud máxima de una línea lógica (tras unir las continuaciones `\`). */
export const MAX_REQUIREMENT_LINE_LENGTH = 1000;

/**
 * Versión simple de PEP 440: un único especificador (`==4.2.7`, `~=2.1`, `>=3`, `<2.0.0rc1`)
 * con hasta 4 componentes y sufijos cortos. Nada de listas (`>=1,<2`), comodines raros ni texto.
 */
const PYTHON_VERSION =
  /^(?:===?|~=|>=|<=|!=|>|<)?\s*v?\d{1,9}(?:\.\d{1,9}){0,3}(?:\.\*)?(?:(?:a|b|rc)\d{1,9})?(?:\.post\d{1,9})?(?:\.dev\d{1,9})?$/;

/** La versión si es un especificador simple de PEP 440 o un rango simple de Poetry (`^1.2`). */
export function safePythonVersion(declared: string | undefined): string | undefined {
  if (declared === undefined) return undefined;
  const version = declared.trim();
  if (version.length > 50) return undefined;
  if (PYTHON_VERSION.test(version)) return version.replaceAll(/\s+/g, "");
  return safeVersion(version);
}

/** Nombre al inicio de un requisito, extras opcionales y el resto. Expresiones sin anidamiento. */
const REQUIREMENT = /^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(?:\[[^\]]*\])?\s*(.*)$/s;

/** Lo que puede seguir al nombre: nada, URL (`@`), versión, paréntesis o marcador (`;`). */
const REQUIREMENT_REST = /^(?:$|[@(;=<>!~])/;

/** Nombres que en realidad son archivos de distribución (`paquete-1.0-py3-none-any.whl`). */
const ARCHIVE = /\.(?:whl|zip|tar|gz|tgz|bz2|xz|egg)$/i;

/**
 * Un requisito de PEP 508 (`Django[argon2]>=4.2 ; python_version >= "3.10"`). Devuelve el nombre
 * (sin normalizar) y la versión si es simple. `nombre @ url` da solo el nombre; la URL nunca se
 * copia. `undefined` si no empieza por un nombre válido (rutas, URLs, `git+…`, variables).
 */
export function parseRequirement(text: string): { name: string; version?: string } | undefined {
  const match = REQUIREMENT.exec(text.trim());
  const name = match?.[1];
  let rest = match?.[2] ?? "";
  if (name === undefined || !isPythonName(name) || ARCHIVE.test(name)) return undefined;
  if (!REQUIREMENT_REST.test(rest)) return undefined;
  if (rest.startsWith("@")) return { name };
  const marker = rest.indexOf(";");
  if (marker !== -1) rest = rest.slice(0, marker);
  rest = rest.trim();
  if (rest.startsWith("(") && rest.endsWith(")")) rest = rest.slice(1, -1).trim();
  const version = rest === "" ? undefined : safePythonVersion(rest);
  return version === undefined ? { name } : { name, version };
}

/**
 * Dependencias de un `requirements.txt`. Formato estricto, línea a línea:
 * - Se unen las continuaciones `\` y se quitan los comentarios (`#` al inicio o tras un espacio).
 * - Se ignoran las líneas de opciones (empiezan por `-`): `-r`, `-c`, `-e`, `--index-url`…
 * - Las opciones al final de un requisito (`--hash=…`) se cortan.
 * - Lo que no es un requisito con nombre (rutas, URLs, `git+…`, `${VAR}`) se ignora.
 */
export function parseRequirementsTxt(text: string): PythonDependencies {
  const dependencies = new Map<string, string | undefined>();
  let logical = "";
  let tooLong = false;
  for (const raw of text.split(/\r?\n/, MAX_REQUIREMENT_LINES)) {
    const continues = raw.endsWith("\\");
    if (!tooLong) logical += continues ? `${raw.slice(0, -1)} ` : raw;
    tooLong ||= logical.length > MAX_REQUIREMENT_LINE_LENGTH;
    if (continues) continue;
    // Una línea lógica demasiado larga se descarta entera.
    if (!tooLong) addRequirementLine(dependencies, logical);
    logical = "";
    tooLong = false;
  }
  if (!tooLong) addRequirementLine(dependencies, logical);
  return dependencies;
}

function addRequirementLine(target: Map<string, string | undefined>, raw: string): void {
  let line = raw;
  const comment = line.search(/(?:^|\s)#/);
  if (comment !== -1) line = line.slice(0, comment);
  line = line.trim();
  if (line === "" || line.startsWith("-")) return;
  const option = line.search(/\s-/);
  if (option !== -1) line = line.slice(0, option);
  const requirement = parseRequirement(line);
  if (requirement) add(target, requirement.name, requirement.version);
}

/** Agrega una dependencia por su nombre normalizado; la primera aparición gana. */
function add(target: Map<string, string | undefined>, name: string, version: string | undefined) {
  const key = normalizePythonName(name);
  if (!target.has(key)) target.set(key, version);
}

/**
 * Grupos de dependencias que son de desarrollo: extras de `[project.optional-dependencies]`,
 * grupos de Poetry y palabras del nombre de un `requirements-*.txt`.
 */
const DEV_WORDS: ReadonlySet<string> = new Set([
  "ci",
  "dev",
  "develop",
  "development",
  "doc",
  "docs",
  "lint",
  "linting",
  "local",
  "test",
  "testing",
  "tests",
  "types",
  "typing",
]);

/** `true` si el nombre de un grupo o archivo (`dev`, `requirements-test.txt`) es de desarrollo. */
export function isDevGroup(name: string): boolean {
  return name
    .toLowerCase()
    .split(/[-_.]+/)
    .some((word) => DEV_WORDS.has(word));
}

/**
 * Nombre de proyecto que se puede mostrar: PEP 508 y en minúsculas, como exige npm. PEP 508
 * admite mayúsculas y `_`, así que un token con forma de GitHub (`ghp_…`) pasaría: lo encontró la
 * regresión de seguridad (ADR-017). Con mayúsculas se usa el nombre de la carpeta. Además pasa
 * `isSafeName`: un token en minúsculas también puede ser un nombre válido (3.8, P1).
 */
export function isSafeProjectName(name: string): boolean {
  return isPythonName(name) && name === name.toLowerCase() && isSafeName(name);
}

/** Lee `pyproject.toml`. `undefined` si no es TOML válido o pasa del tamaño máximo. */
export function parsePyproject(text: string): PythonManifest | undefined {
  const document = parseToml(text);
  if (!document) return undefined;
  const runtime = new Map<string, string | undefined>();
  const dev = new Map<string, string | undefined>();

  // PEP 621: [project].
  const project = table(document, "project");
  addRequirementList(runtime, field(project, "dependencies"));
  const optional = table(project, "optional-dependencies");
  for (const [group, list] of entries(optional)) {
    addRequirementList(isDevGroup(group) ? dev : runtime, list);
  }
  // PEP 735: [dependency-groups] (uv, pip). Siempre de desarrollo.
  for (const [, list] of entries(table(document, "dependency-groups"))) {
    addRequirementList(dev, list);
  }

  const tool = table(document, "tool");
  const uv = table(tool, "uv");
  // uv: `dev-dependencies` (anterior a PEP 735).
  addRequirementList(dev, field(uv, "dev-dependencies"));

  // Poetry: [tool.poetry.dependencies] es de ejecución; `dev-dependencies` y los grupos
  // ([tool.poetry.group.<nombre>.dependencies]), de desarrollo.
  const poetry = table(tool, "poetry");
  addPoetryTable(runtime, table(poetry, "dependencies"));
  addPoetryTable(dev, table(poetry, "dev-dependencies"));
  for (const [, value] of entries(table(poetry, "group"))) {
    addPoetryTable(dev, table(asTable(value), "dependencies"));
  }

  const name = [field(project, "name"), field(poetry, "name")].find(
    (n): n is string => typeof n === "string" && isSafeProjectName(n),
  );
  return {
    ...(name === undefined ? {} : { name }),
    runtime,
    dev,
    isProject: project !== undefined || poetry !== undefined,
    usesPoetry: poetry !== undefined,
    isUvWorkspace: table(uv, "workspace") !== undefined,
  };
}

/** Lista de requisitos PEP 508 (strings); lo demás se ignora. */
function addRequirementList(target: Map<string, string | undefined>, value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (typeof item !== "string" || item.length > MAX_REQUIREMENT_LINE_LENGTH) continue;
    const requirement = parseRequirement(item);
    if (requirement) add(target, requirement.name, requirement.version);
  }
}

/**
 * Tabla de dependencias de Poetry: `nombre = "^1.2"` o `nombre = { version = "^1.2", … }`. Las
 * claves `git`, `url`, `path` o `source` nunca se leen. `python` no es una dependencia.
 */
function addPoetryTable(
  target: Map<string, string | undefined>,
  value: Record<string, unknown> | undefined,
) {
  for (const [name, spec] of entries(value)) {
    if (name.toLowerCase() === "python" || !isPythonName(name)) continue;
    const declared = typeof spec === "string" ? spec : field(asTable(spec), "version");
    add(target, name, typeof declared === "string" ? safePythonVersion(declared) : undefined);
  }
}

/** Tabla TOML (objeto que no es array ni fecha), o `undefined`. */
function asTable(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  if (value instanceof Date) return undefined;
  return value as Record<string, unknown>;
}

/** Campo propio de una tabla (nunca heredado). */
function field(container: Record<string, unknown> | undefined, key: string): unknown {
  return container !== undefined && Object.hasOwn(container, key) ? container[key] : undefined;
}

function table(container: Record<string, unknown> | undefined, key: string) {
  return asTable(field(container, key));
}

/** Entradas propias, ordenadas por clave (determinismo). */
function entries(container: Record<string, unknown> | undefined): [string, unknown][] {
  if (container === undefined) return [];
  return Object.keys(container)
    .toSorted(compare)
    .map((key) => [key, container[key]]);
}
