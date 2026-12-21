/**
 * Lectura de `build.gradle` y `build.gradle.kts` (tarea 6A.3c, ADR-045, C5). Un script de Gradle
 * es código Groovy o Kotlin: nunca se ejecuta. Se recorre línea a línea buscando solo las formas
 * declarativas habituales:
 *
 * - Dependencias de ejecución (`implementation`, `api`, `runtimeOnly` y las antiguas `compile` y
 *   `runtime`) con una coordenada `"grupo:artefacto[:versión]"` (también dentro de `platform(…)`)
 *   o con `group:`/`name:` (`group =`/`name =` en Kotlin). Las de test, `compileOnly` y los
 *   procesadores de anotaciones no cuentan. La versión solo si es `X.Y.Z`.
 * - Plugins (`id("…")`, `id '…'`, `apply plugin: '…'`): los de Spring Boot, Quarkus, Micronaut y
 *   Ktor cuentan como su dependencia principal; esos y `application` marcan una app.
 * - Versión de Java: `JavaLanguageVersion.of(17)`, `jvmToolchain(17)`, `JavaVersion.VERSION_17`
 *   o `sourceCompatibility = "17"`.
 *
 * Es una app si declara alguna dependencia de ejecución o un plugin de app; la raíz de un proyecto
 * multimódulo que solo configura no lo es. Lo dinámico (catálogos `libs.…`, variables en las
 * coordenadas, bucles) no se ve.
 */
import { isMavenCoordinate, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import { EXACT_VERSION, LANGUAGE_VERSION, type AppManifest } from "./app-manifest.ts";

/** Líneas que se miran como mucho. */
const MAX_LINES = 20_000;

/** Longitud máxima de una línea que se examina: más larga, no es una declaración normal. */
const MAX_LINE_LENGTH = 1000;

/** Separa las declaraciones de una línea. */
const STATEMENT_SEPARATOR = /[{};]/;

/** Configuraciones de ejecución. */
const RUNTIME_CONFIGURATIONS = "implementation|api|runtimeOnly|compile|runtime";

/** `implementation("g:a:v")`, `api 'g:a'`, `implementation(platform("g:a:v"))`. */
const COORDINATE_LINE = new RegExp(
  `^(?:${RUNTIME_CONFIGURATIONS})\\s{0,10}\\(?\\s{0,10}(?:(?:enforcedPlatform|platform)\\s{0,10}\\(\\s{0,10})?(["'])([^"'\\s]{1,300})\\1`,
);

/** `implementation group: 'g', name: 'a', version: 'v'` (Groovy) o con `=` (Kotlin). */
const MAP_LINE = new RegExp(`^(?:${RUNTIME_CONFIGURATIONS})\\b(.*)$`);
const MAP_GROUP = /\bgroup\s{0,10}[:=]\s{0,10}["']([^"'\s]{1,100})["']/;
const MAP_NAME = /\bname\s{0,10}[:=]\s{0,10}["']([^"'\s]{1,100})["']/;
const MAP_VERSION = /\bversion\s{0,10}[:=]\s{0,10}["']([^"'\s]{1,50})["']/;

const PLUGIN_ID = /^id\s{0,10}\(?\s{0,10}["']([A-Za-z0-9_.-]{1,100})["']/;
const APPLY_PLUGIN =
  /^apply\s{0,10}\(?\s{0,10}plugin\s{0,10}[:=]\s{0,10}["']([A-Za-z0-9_.-]{1,100})["']/;
/** `application` a secas dentro de `plugins { … }` (Groovy y Kotlin). */
const BARE_APPLICATION = /^application$/;

const JAVA_VERSION_PATTERNS: readonly RegExp[] = [
  /JavaLanguageVersion\.of\(\s{0,10}["']?(\d{1,3})["']?\s{0,10}\)/,
  /jvmToolchain\(\s{0,10}(\d{1,3})\s{0,10}\)/,
  /JavaVersion\.VERSION_(\d{1,2}(?:_\d{1,2})?)\b/,
  /^(?:source|target)Compatibility\s{0,10}=\s{0,10}["']?(\d{1,2}(?:\.\d{1,2})?)["']?$/,
];

/** Plugins que delatan un framework: id → su dependencia principal (coordenada de Maven). */
export const FRAMEWORK_PLUGINS: Readonly<Record<string, string>> = {
  "io.ktor.plugin": "io.ktor:ktor-server-core",
  "io.micronaut.application": "io.micronaut:micronaut-runtime",
  "io.quarkus": "io.quarkus:quarkus-core",
  "org.springframework.boot": "org.springframework.boot:spring-boot",
};

export function parseGradle(text: string): AppManifest {
  const dependencies = new Map<string, string | undefined>();
  let appPlugin = false;
  let languageVersion: string | undefined;
  let inBlockComment = false;
  for (const raw of text.split("\n", MAX_LINES)) {
    if (raw.length > MAX_LINE_LENGTH) continue;
    const stripped = stripComments(raw, inBlockComment);
    inBlockComment = stripped.inBlockComment;
    // `plugins { id("…") }` y `dependencies { … }` caben en una línea: cada trozo entre llaves o
    // `;` es una declaración.
    for (const statement of stripped.code.split(STATEMENT_SEPARATOR)) {
      const line = statement.trim();
      if (line === "") continue;

      const coordinate = COORDINATE_LINE.exec(line)?.[2];
      if (coordinate !== undefined) {
        const [group, artifact, version] = coordinate.split(":");
        add(dependencies, `${group ?? ""}:${artifact ?? ""}`, version);
        continue;
      }
      const map = MAP_LINE.exec(line)?.[1];
      if (map !== undefined) {
        const group = MAP_GROUP.exec(map)?.[1];
        const name = MAP_NAME.exec(map)?.[1];
        if (group !== undefined && name !== undefined) {
          add(dependencies, `${group}:${name}`, MAP_VERSION.exec(map)?.[1]);
        }
        continue;
      }
      const plugin = PLUGIN_ID.exec(line)?.[1] ?? APPLY_PLUGIN.exec(line)?.[1];
      if (plugin !== undefined || BARE_APPLICATION.test(line)) {
        const id = plugin ?? "application";
        const framework = Object.hasOwn(FRAMEWORK_PLUGINS, id) ? FRAMEWORK_PLUGINS[id] : undefined;
        if (framework !== undefined) add(dependencies, framework, undefined);
        if (framework !== undefined || id === "application") appPlugin = true;
        continue;
      }
      languageVersion ??= javaVersion(line);
    }
  }
  return {
    isApp: appPlugin || dependencies.size > 0,
    languageVersion,
    dependencies,
  };
}

function add(out: Map<string, string | undefined>, name: string, version: string | undefined) {
  if (out.size >= MAX_DEPENDENCY_NAMES || !isMavenCoordinate(name) || out.has(name)) return;
  out.set(name, version !== undefined && EXACT_VERSION.test(version) ? version : undefined);
}

function javaVersion(line: string): string | undefined {
  for (const pattern of JAVA_VERSION_PATTERNS) {
    const raw = pattern.exec(line)?.[1];
    if (raw === undefined) continue;
    // `VERSION_1_8` → `1.8`.
    const version = raw.replaceAll("_", ".");
    if (LANGUAGE_VERSION.test(version)) return version;
  }
  return undefined;
}

/**
 * Quita los comentarios `//` y `/* … *\/` que no están dentro de una cadena. Devuelve si la línea
 * termina dentro de un comentario de bloque.
 */
function stripComments(
  line: string,
  startsInBlock: boolean,
): { code: string; inBlockComment: boolean } {
  let code = "";
  let inBlock = startsInBlock;
  let quote: string | undefined;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];
    if (inBlock) {
      if (char === "*" && next === "/") {
        inBlock = false;
        i++;
      }
    } else if (quote !== undefined) {
      code += char;
      if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'") {
      quote = char;
      code += char;
    } else if (char === "/" && next === "/") {
      break;
    } else if (char === "/" && next === "*") {
      inBlock = true;
      i++;
    } else {
      code += char;
    }
  }
  return { code, inBlockComment: inBlock };
}
