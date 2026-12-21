/**
 * Lectura de `pom.xml` (tarea 6A.3c, ADR-045, C4) con `parseXml` (sin DTD ni entidades), sin
 * ejecutar Maven ni resolver el POM efectivo.
 *
 * - `packaging` `pom` es un agregador o un POM padre: no es una app.
 * - Solo los `<dependencies>` directos de `<project>`: ni `dependencyManagement`, ni plugins, ni
 *   perfiles. Los de ámbito `test`, `provided` o `system` no cuentan.
 * - El `<parent>` cuenta como dependencia (`spring-boot-starter-parent` delata Spring Boot).
 * - La versión se copia solo si es `X.Y.Z`; `${…}` no se resuelve.
 * - Versión de Java: `maven.compiler.release`, `java.version`, `maven.compiler.source` o
 *   `maven.compiler.target`, con formato estricto (`17`, `1.8`).
 */
import { isMavenCoordinate, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import { EXACT_VERSION, LANGUAGE_VERSION, type AppManifest } from "./app-manifest.ts";
import { child, childrenNamed, childText, parseXml, type XmlElement } from "./xml.ts";

/** Ámbitos que no llegan a ejecución. */
const NON_RUNTIME_SCOPES: ReadonlySet<string> = new Set(["test", "provided", "system"]);

/** Propiedades con la versión de Java, por preferencia. */
const JAVA_VERSION_PROPERTIES = [
  "maven.compiler.release",
  "java.version",
  "maven.compiler.source",
  "maven.compiler.target",
] as const;

/** El manifiesto, o `undefined` si no es un POM legible. */
export function parsePomXml(text: string): AppManifest | undefined {
  const project = parseXml(text);
  if (project?.name !== "project") return undefined;
  const dependencies = new Map<string, string | undefined>();
  const parent = child(project, "parent");
  if (parent) addDependency(dependencies, parent);
  const list = child(project, "dependencies");
  if (list) {
    for (const dep of childrenNamed(list, "dependency")) {
      if (dependencies.size >= MAX_DEPENDENCY_NAMES) break;
      const scope = childText(dep, "scope") ?? "";
      if (!NON_RUNTIME_SCOPES.has(scope)) addDependency(dependencies, dep);
    }
  }
  return {
    isApp: childText(project, "packaging") !== "pom",
    name: childText(project, "artifactId"),
    languageVersion: javaVersion(child(project, "properties")),
    dependencies,
  };
}

function addDependency(out: Map<string, string | undefined>, dep: XmlElement): void {
  const name = `${childText(dep, "groupId") ?? ""}:${childText(dep, "artifactId") ?? ""}`;
  if (!isMavenCoordinate(name) || out.has(name)) return;
  const version = childText(dep, "version");
  out.set(name, version !== undefined && EXACT_VERSION.test(version) ? version : undefined);
}

function javaVersion(properties: XmlElement | undefined): string | undefined {
  if (!properties) return undefined;
  for (const key of JAVA_VERSION_PROPERTIES) {
    const value = childText(properties, key);
    if (value !== undefined && LANGUAGE_VERSION.test(value)) return value;
  }
  return undefined;
}
