/**
 * Lectura de un workflow de GitHub Actions para la lente de despliegue (ADR-031, E3 y E4).
 * YAML con `parseYaml` (entrada no confiable, ADR-015). De cada paso solo se mira `uses`, `with`
 * y si su `run` contiene un comando de despliegue conocido: el texto de `run` nunca sale de aquí.
 */
import { parseYaml } from "@infra-map/override/yaml";
import {
  DEPLOY_TARGETS,
  FIRST_PARTY_OWNERS,
  IMAGE_PUSH_ACTIONS,
  IMAGE_PUSH_COMMAND,
  WORKFLOW_EVENTS,
  type DeployTarget,
} from "./rules.ts";

/** Jobs y pasos máximos que se miran de un workflow. */
export const MAX_JOBS = 200;
export const MAX_STEPS = 200;
/** Longitud máxima de un `run` que se busca (el resto se ignora). */
const MAX_RUN_LENGTH = 20_000;

export interface Deployment {
  target: DeployTarget;
  /** Carpeta de trabajo normalizada (sin `./` ni `/` final), si se declara y es segura. */
  directory: string | undefined;
  /** Clave del catálogo del servicio concreto (Cloud Run, Pages…), si la acción o el comando lo dice. */
  service?: string | undefined;
}

export interface WorkflowFacts {
  /** Eventos conocidos que lo disparan, sin repetir y ordenados. */
  triggers: string[];
  jobs: number;
  pullRequestTarget: boolean;
  /** Algún paso hace checkout (`actions/checkout`): con `pull_request_target`, del código del PR. */
  checksOut: boolean;
  /** Algún job sin `permissions` y sin `permissions` a nivel del workflow. */
  missingPermissions: boolean;
  /** Acciones de terceros (no `actions/` ni `github/`) sin fijar por SHA. */
  unpinnedActions: number;
  deployments: Deployment[];
  /** Publica una imagen de contenedor (`docker push`, `build-push-action` con `push`). */
  pushesImage: boolean;
}

const ACTION =
  /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})(?:\/[^@\s]{0,200})?@([^\s]{1,200})$/;
const SHA = /^[0-9a-f]{40}$/;

/** Hechos del workflow, o `undefined` si no es un workflow válido. */
export function readWorkflow(text: string): WorkflowFacts | undefined {
  const document = parseYaml(text);
  if (!isRecord(document)) return undefined;
  const jobs = own(document, "jobs");
  if (!isRecord(jobs)) return undefined;
  const triggers = events(own(document, "on"));
  const facts: WorkflowFacts = {
    triggers,
    jobs: 0,
    pullRequestTarget: triggers.includes("pull_request_target"),
    checksOut: false,
    missingPermissions: false,
    unpinnedActions: 0,
    deployments: [],
    pushesImage: false,
  };
  const topPermissions = Object.hasOwn(document, "permissions");
  const topDirectory = defaultDirectory(document);
  const unpinned = new Set<string>();
  for (const job of Object.values(jobs).slice(0, MAX_JOBS)) {
    if (!isRecord(job)) continue;
    facts.jobs++;
    if (!topPermissions && !Object.hasOwn(job, "permissions")) facts.missingPermissions = true;
    const jobDirectory = defaultDirectory(job) ?? topDirectory;
    const steps = own(job, "steps");
    if (!Array.isArray(steps)) continue;
    for (const step of steps.slice(0, MAX_STEPS)) {
      if (isRecord(step)) readStep(step, jobDirectory, facts, unpinned);
    }
  }
  facts.unpinnedActions = unpinned.size;
  facts.deployments = dedupe(facts.deployments);
  return facts;
}

function readStep(
  step: Record<string, unknown>,
  jobDirectory: string | undefined,
  facts: WorkflowFacts,
  unpinned: Set<string>,
): void {
  const directory = safeDirectory(own(step, "working-directory")) ?? jobDirectory;
  const uses = own(step, "uses");
  if (typeof uses === "string") {
    const match = ACTION.exec(uses.trim());
    if (match) {
      const owner = (match[1] ?? "").toLowerCase();
      const action = `${owner}/${(match[2] ?? "").toLowerCase()}`;
      if (!FIRST_PARTY_OWNERS.has(owner) && !SHA.test(match[3] ?? "")) unpinned.add(action);
      if (action === "actions/checkout") facts.checksOut = true;
      const params = own(step, "with");
      const target = DEPLOY_TARGETS.find((t) => t.actions.includes(action));
      if (target) {
        const given = isRecord(params) ? safeDirectory(own(params, "workingDirectory")) : undefined;
        const service = actionService(target, action, params);
        facts.deployments.push({ target, directory: given ?? directory, service });
      }
      if (IMAGE_PUSH_ACTIONS.has(action) && isRecord(params) && isTrue(own(params, "push"))) {
        facts.pushesImage = true;
      }
    }
  }
  const run = own(step, "run");
  if (typeof run !== "string") return;
  const script = run.slice(0, MAX_RUN_LENGTH);
  for (const target of DEPLOY_TARGETS) {
    if (target.commands.some((command) => command.test(script))) {
      const at = commandDirectory(script) ?? directory;
      const services = (target.services ?? []).filter((s) =>
        (s.commands ?? []).some((command) => command.test(script)),
      );
      if (services.length === 0) facts.deployments.push({ target, directory: at });
      for (const { key } of services)
        facts.deployments.push({ target, directory: at, service: key });
    }
  }
  if (IMAGE_PUSH_COMMAND.test(script)) facts.pushesImage = true;
}

/** Servicio de la nube por la acción misma o por sus entradas `with:` (texto acotado). */
function actionService(target: DeployTarget, action: string, params: unknown): string | undefined {
  const input = (name: string): string | undefined => {
    const value = isRecord(params) ? own(params, name) : undefined;
    return typeof value === "string" ? value.slice(0, MAX_RUN_LENGTH) : undefined;
  };
  return target.services?.find(
    (s) =>
      s.actions?.includes(action) === true ||
      (s.inputs ?? []).some(({ name, pattern }) => {
        const value = input(name);
        return value !== undefined && pattern.test(value);
      }),
  )?.key;
}

/** `on: push`, `on: [push, pull_request]` u `on: { push: …, schedule: … }`. */
function events(value: unknown): string[] {
  let names: unknown[] = [];
  if (typeof value === "string") names = [value];
  else if (Array.isArray(value)) names = value;
  else if (isRecord(value)) names = Object.keys(value);
  const known = names.filter((n): n is string => typeof n === "string" && WORKFLOW_EVENTS.has(n));
  return [...new Set(known)].toSorted();
}

/** `defaults.run.working-directory` de un workflow o un job. */
function defaultDirectory(record: Record<string, unknown>): string | undefined {
  const defaults = own(record, "defaults");
  const run = isRecord(defaults) ? own(defaults, "run") : undefined;
  return isRecord(run) ? safeDirectory(own(run, "working-directory")) : undefined;
}

/** `cd carpeta && …` al principio de un `run`. */
function commandDirectory(script: string): string | undefined {
  const match = /^\s*cd\s+([A-Za-z0-9._/-]{1,200})\s*(?:&&|;|\n)/.exec(script);
  return match ? safeDirectory(match[1]) : undefined;
}

/**
 * Carpeta relativa a la raíz del repo, normalizada (`./apps/web/` → `apps/web`, `.` → `""`), o
 * `undefined` si tiene variables, es absoluta, sale del repo o no tiene un formato simple.
 */
export function safeDirectory(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[A-Za-z0-9._/-]{1,200}$/.test(value)) return undefined;
  if (value.startsWith("/")) return undefined;
  const parts = value.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.includes("..")) return undefined;
  return parts.join("/");
}

function dedupe(deployments: readonly Deployment[]): Deployment[] {
  const seen = new Set<string>();
  return deployments.filter((d) => {
    const key = `${d.target.slug}\0${d.directory ?? ""}\0${d.service ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isTrue(value: unknown): boolean {
  return value === true || value === "true";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
