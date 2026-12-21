/**
 * Lectura de `.csproj` de estilo SDK (tarea 6A.3c, ADR-045, C6) con `parseXml` (sin DTD ni
 * entidades), sin ejecutar `dotnet` ni MSBuild.
 *
 * - `PackageReference Include` y `FrameworkReference Include` de cualquier `ItemGroup`: los ids
 *   que pasan `isNugetId`. La versión (atributo o elemento `Version`) solo si es `X.Y.Z`.
 * - `Sdk="Microsoft.NET.Sdk.Web"` equivale a `Microsoft.AspNetCore.App` (ASP.NET Core).
 * - Es una app si es ejecutable (`OutputType` `Exe`/`WinExe`) o usa el SDK Web o Worker. Una
 *   biblioteca y un proyecto de test (`IsTestProject` o `Microsoft.NET.Test.Sdk`) no lo son.
 * - `TargetFramework` (o el primero de `TargetFrameworks`) da la versión de .NET: `net8.0` →
 *   `8.0`, `netcoreapp3.1` → `3.1`, `net48` → `4.8`.
 * - Las condiciones de MSBuild, los `Import` y `Directory.*.props` no se evalúan.
 */
import { isNugetId, MAX_DEPENDENCY_NAMES } from "../tech/catalog.ts";
import { EXACT_VERSION, LANGUAGE_VERSION, type AppManifest } from "./app-manifest.ts";
import { child, childrenNamed, childText, parseXml, type XmlElement } from "./xml.ts";

/** Referencia del framework de ASP.NET Core (la que implica el SDK Web). */
export const ASPNETCORE_FRAMEWORK = "Microsoft.AspNetCore.App";

/** SDK de un proyecto web o de servicio en segundo plano: siempre es una app. */
const APP_SDKS: ReadonlySet<string> = new Set([
  "microsoft.net.sdk.web",
  "microsoft.net.sdk.worker",
]);

const EXECUTABLE_OUTPUTS: ReadonlySet<string> = new Set(["exe", "winexe"]);

/** `net8.0`, `net8.0-windows`, `netcoreapp3.1`: la versión tras el prefijo. */
const MODERN_TFM = /^net(?:coreapp)?(\d{1,2}\.\d{1,2})(?:-[a-z0-9.]{1,30})?$/;

/** .NET Framework: `net48` → `4.8`, `net472` → `4.7.2`. */
const FRAMEWORK_TFM = /^net(\d)(\d)(\d)?$/;

/** El manifiesto, o `undefined` si no es un proyecto legible. */
export function parseCsproj(text: string): AppManifest | undefined {
  const project = parseXml(text);
  if (project?.name !== "Project") return undefined;
  const sdk = sdkOf(project);
  const properties = new Map<string, string>();
  const dependencies = new Map<string, string | undefined>();
  if (sdk === "microsoft.net.sdk.web") dependencies.set(ASPNETCORE_FRAMEWORK, undefined);
  for (const group of project.children) {
    if (group.name === "PropertyGroup") {
      for (const prop of group.children) {
        if (!properties.has(prop.name)) properties.set(prop.name, prop.text);
      }
    } else if (group.name === "ItemGroup") {
      addReferences(dependencies, group);
    }
  }
  const isTest =
    properties.get("IsTestProject")?.toLowerCase() === "true" ||
    [...dependencies.keys()].some((id) => id.toLowerCase() === "microsoft.net.test.sdk");
  const isExecutable =
    EXECUTABLE_OUTPUTS.has(properties.get("OutputType")?.toLowerCase() ?? "") ||
    (sdk !== undefined && APP_SDKS.has(sdk));
  const framework =
    properties.get("TargetFramework") ?? properties.get("TargetFrameworks")?.split(";")[0];
  return {
    isApp: isExecutable && !isTest,
    name: properties.get("AssemblyName"),
    languageVersion: dotnetVersion(framework?.trim().toLowerCase()),
    dependencies,
  };
}

/** SDK del proyecto (atributo `Sdk` o elemento `<Sdk Name>`), en minúsculas y sin versión. */
function sdkOf(project: XmlElement): string | undefined {
  const raw = project.attributes.get("Sdk") ?? child(project, "Sdk")?.attributes.get("Name");
  return raw?.split("/")[0]?.trim().toLowerCase();
}

function addReferences(out: Map<string, string | undefined>, group: XmlElement): void {
  const refs = [
    ...childrenNamed(group, "PackageReference"),
    ...childrenNamed(group, "FrameworkReference"),
  ];
  for (const ref of refs) {
    if (out.size >= MAX_DEPENDENCY_NAMES) return;
    const id = ref.attributes.get("Include")?.trim() ?? "";
    if (!isNugetId(id) || out.has(id)) continue;
    const version = ref.attributes.get("Version") ?? childText(ref, "Version");
    out.set(id, version !== undefined && EXACT_VERSION.test(version) ? version : undefined);
  }
}

function dotnetVersion(framework: string | undefined): string | undefined {
  if (framework === undefined) return undefined;
  const modern = MODERN_TFM.exec(framework)?.[1];
  if (modern !== undefined) return modern;
  const old = FRAMEWORK_TFM.exec(framework);
  if (!old) return undefined;
  const version = [old[1], old[2], old[3]].filter((p) => p !== undefined).join(".");
  return LANGUAGE_VERSION.test(version) ? version : undefined;
}
