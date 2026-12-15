/**
 * Qué archivos mira la lente de despliegue (ADR-031). Solo se decide por la ruta: nada se lee
 * aquí.
 */
import path from "node:path";
import { TEST_DIRS } from "../../code/files.ts";
import type { RepoFile } from "../../repo/reader.ts";
import {
  DEPLOY_TARGETS,
  IAC_FILES,
  KUBERNETES_DIRS,
  type DeployTarget,
  type IacTool,
} from "./rules.ts";

export type DeploymentFile =
  | { kind: "dockerfile" }
  | { kind: "workflow" }
  | { kind: "terraform" }
  /** Herramienta de IaC que solo se cuenta, sin leer el archivo. */
  | { kind: "iac"; tool: Exclude<IacTool, "terraform"> }
  /** Configuración de una plataforma de despliegue (`wrangler.toml`, `fly.toml`…). */
  | { kind: "platform"; target: DeployTarget };

/** Carpetas de pruebas y ejemplos: no describen cómo se despliega el proyecto. */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
  ...TEST_DIRS,
  "__fixtures__",
  "__mocks__",
  "example",
  "examples",
  "fixtures",
  "testdata",
]);

/** Única carpeta oculta que se lee: los workflows de GitHub Actions. */
const WORKFLOWS_DIR = ".github/workflows";

const PLATFORM_FILES: ReadonlyMap<string, DeployTarget> = new Map(
  DEPLOY_TARGETS.flatMap((target) => target.configFiles.map((name) => [name, target] as const)),
);

/** Qué es el archivo para la lente, o `undefined` si no lo mira. */
export function deploymentFile(file: RepoFile): DeploymentFile | undefined {
  const name = file.name;
  const extension = path.posix.extname(name).toLowerCase();
  const yaml = extension === ".yml" || extension === ".yaml";
  if (file.dir === WORKFLOWS_DIR) return yaml ? { kind: "workflow" } : undefined;
  const dirs = file.dir === "" ? [] : file.dir.split("/");
  if (dirs.some((dir) => dir.startsWith(".") || SKIPPED_DIRS.has(dir))) return undefined;
  if (isDockerfile(name)) return { kind: "dockerfile" };
  if (extension === ".tf") return { kind: "terraform" };
  const tool = IAC_FILES.get(name);
  if (tool !== undefined && tool !== "terraform") return { kind: "iac", tool };
  if (yaml && dirs.some((dir) => KUBERNETES_DIRS.has(dir))) {
    return { kind: "iac", tool: "kubernetes" };
  }
  const target = PLATFORM_FILES.get(name);
  return target === undefined ? undefined : { kind: "platform", target };
}

/** `Dockerfile`, `Dockerfile.prod`, `api.dockerfile` o `Containerfile`. */
export function isDockerfile(name: string): boolean {
  return (
    name === "Dockerfile" ||
    name.startsWith("Dockerfile.") ||
    name.toLowerCase().endsWith(".dockerfile") ||
    name === "Containerfile"
  );
}
