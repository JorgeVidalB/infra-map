/**
 * Lente de despliegue (tarea 5.5, ADR-031): Dockerfiles, workflows de GitHub Actions, destinos de
 * despliegue e infraestructura como código. No necesita AST: lee texto y YAML.
 *
 * - **Dockerfiles** (E2): imagen base (nombre del catálogo), etapas y avisos (`latest`, root,
 *   `ADD` con URL, `curl | sh`). Sobre el contenedor de su carpeta, o el sistema.
 * - **Workflows** (E3): jobs, disparadores conocidos y avisos (`pull_request_target`, sin
 *   `permissions`, acciones de terceros sin fijar por SHA). Sobre el sistema.
 * - **Destinos** (E4): acciones, comandos y archivos de configuración de un catálogo cerrado
 *   (`DEPLOY_TARGETS`). Crean el nodo `cloud:<slug>` (nivel 1) y una arista `deploy` desde la app
 *   de la carpeta de trabajo, o desde el sistema.
 * - **IaC** (E5): Terraform (con sus proveedores conocidos), Helm, Kustomize, Kubernetes, Pulumi y
 *   Serverless; solo se cuentan.
 *
 * Los mensajes son fijos o llevan nombres de las listas propias y números: nunca texto del repo.
 */
import type { Edge, Finding, Tech } from "@infra-map/graph-schema";
import type { AlertRuleId } from "@infra-map/graph-schema/alert-rules";
import { containers, ownerOf, type Container } from "../../code/scan.ts";
import type { NodeDraft } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { makeId, ROOT_ID } from "../../ids.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { safeVersion } from "@infra-map/override/version";
import { compare, type RepoFile } from "../../repo/reader.ts";
import type { TechCatalog } from "../../tech/catalog.ts";
import { loadStackAnalyserCatalog } from "../../tech/stack-analyser.ts";
import type { Lens, LensContext, LensResult, RuleVerdict } from "../types.ts";
import { finalBase, finalUser, readDockerfile, type BaseImage } from "./dockerfile.ts";
import { deploymentFile, type DeploymentFile } from "./files.ts";
import {
  IAC_LABELS,
  TERRAFORM_PROVIDER_BLOCK,
  TERRAFORM_PROVIDER_SOURCE,
  TERRAFORM_PROVIDERS,
  type DeployTarget,
  type IacTool,
} from "./rules.ts";
import { readWorkflow } from "./workflow.ts";

export const DEPLOYMENT_LENS_ID = "deployment";

export interface DeploymentLensOptions {
  limits?: Partial<CodeLimits>;
  /** Catálogo de tecnologías; inyectable para tests. */
  loadCatalog?: () => Promise<TechCatalog>;
}

type Hit = RuleVerdict & {
  owner: string;
  message: string;
  path?: string | undefined;
  line?: number | undefined;
};

interface Deploy {
  from: string;
  target: DeployTarget;
  /** Nombre del servicio concreto (del catálogo), que se cuelga como tecnología de la nube. */
  service?: string | undefined;
}

/** Recuento de una herramienta de IaC en un nodo. */
interface IacCount {
  files: number;
  providers: Set<string>;
}

/** Lo que va juntando el recorrido. */
interface State {
  hits: Hit[];
  deploys: Deploy[];
  iac: Map<string, Map<IacTool, IacCount>>;
}

export function createDeploymentLens(options: DeploymentLensOptions = {}): Lens {
  const limits: CodeLimits = { ...DEFAULT_CODE_LIMITS, ...options.limits };
  const loadCatalog = options.loadCatalog ?? loadStackAnalyserCatalog;
  return {
    id: DEPLOYMENT_LENS_ID,
    priority: 1,
    async analyze(ctx) {
      const catalog = await loadCatalog();
      const owners = containers(ctx.nodes, ctx.source);
      const system =
        ctx.nodes.find((n) => n.kind === "system" && n.parentId === undefined)?.id ?? ROOT_ID;
      const state: State = { hits: [], deploys: [], iac: new Map() };
      const stopped = await walk(ctx, limits, (file, kind, text) => {
        const owner = ownerOf(file.path, owners) ?? system;
        visitFile({ file, kind, text, owner, system, owners, catalog }, state);
      });
      state.hits.push(...iacHits(state.iac));
      const result = toResult(state, ctx.source, limits, ctx.diagnostics);
      return { ...result, truncated: stopped || result.truncated === true };
    },
  };
}

export const deploymentLens: Lens = createDeploymentLens();

// ---------------------------------------------------------------------------
// Recorrido
// ---------------------------------------------------------------------------

/** Tipos de archivo que se leen; el resto se decide por la ruta. */
const READ_KINDS: ReadonlySet<DeploymentFile["kind"]> = new Set([
  "dockerfile",
  "terraform",
  "workflow",
]);

/**
 * Pasa a `visit` cada archivo de la lente, en orden de ruta y en serie, leyendo solo los que lo
 * necesitan. Con los límites de código (archivos, bytes). Devuelve `true` si paró en uno.
 */
async function walk(
  ctx: LensContext,
  limits: CodeLimits,
  visit: (file: RepoFile, kind: DeploymentFile, text: string | undefined) => void,
): Promise<boolean> {
  let files = 0;
  let bytes = 0;
  for (const file of ctx.repo.files()) {
    ctx.signal.throwIfAborted();
    const kind = deploymentFile(file);
    if (kind === undefined) continue;
    if (!READ_KINDS.has(kind.kind)) {
      visit(file, kind, undefined);
      continue;
    }
    if (files >= limits.maxFiles) {
      ctx.diagnostics.warn("code-limit", `máximo ${limits.maxFiles} archivos de despliegue`);
      return true;
    }
    files++;
    // oxlint-disable-next-line no-await-in-loop -- en serie a propósito (presupuesto determinista)
    const read = await ctx.repo.readText(file.path, { maxBytes: limits.maxFileBytes });
    if (!read.ok) {
      if (read.reason === "budget") return true;
      continue;
    }
    bytes += Buffer.byteLength(read.text);
    if (bytes > limits.maxTotalBytes) {
      const message = `máximo ${limits.maxTotalBytes} bytes de despliegue`;
      ctx.diagnostics.warn("code-limit", message, file.path);
      return true;
    }
    visit(file, kind, read.text);
  }
  return false;
}

interface Visit {
  file: RepoFile;
  kind: DeploymentFile;
  text: string | undefined;
  owner: string;
  system: string;
  owners: readonly Container[];
  catalog: TechCatalog;
}

function visitFile(input: Visit, state: State): void {
  const { file, kind, text, owner } = input;
  switch (kind.kind) {
    case "dockerfile":
      if (text !== undefined) state.hits.push(...dockerfileHits(text, file.path, owner, input));
      return;
    case "workflow":
      if (text !== undefined) workflow(text, file.path, input, state);
      return;
    case "terraform":
      iacCount(state.iac, owner, "terraform").files++;
      if (text !== undefined) terraformProviders(text, iacCount(state.iac, owner, "terraform"));
      return;
    case "iac":
      iacCount(state.iac, owner, kind.tool).files++;
      return;
    case "platform":
      state.deploys.push({ from: owner, target: kind.target });
      state.hits.push({
        owner,
        ruleId: "deployment/platform-config",
        severity: "ok",
        message: `Configuración de despliegue en ${kind.target.name}`,
        path: file.path,
      });
  }
}

// ---------------------------------------------------------------------------
// Dockerfiles (E2)
// ---------------------------------------------------------------------------

function dockerfileHits(
  text: string,
  filePath: string,
  owner: string,
  { catalog }: Pick<Visit, "catalog">,
): Hit[] {
  const facts = readDockerfile(text);
  if (facts === undefined) return [];
  const warning = (ruleId: AlertRuleId, message: string, line?: number): Hit => ({
    owner,
    ruleId,
    severity: "warn",
    message,
    path: filePath,
    line,
  });
  const stages = facts.stages.length;
  const hits: Hit[] = [
    {
      owner,
      ruleId: "deployment/dockerfile",
      severity: "ok",
      message: `Dockerfile: ${describeBase(finalBase(facts.stages), catalog)}${stages > 1 ? ` · ${stages} etapas` : ""}`,
      path: filePath,
    },
  ];
  const unpinned = facts.stages.find((s) => isUnpinned(s.base));
  if (unpinned) {
    const message = "Imagen base sin versión fija (latest o sin etiqueta)";
    hits.push(warning("deployment/docker-unpinned", message, unpinned.line));
  }
  if (finalUser(facts.stages) === "root") {
    hits.push(warning("deployment/docker-root", "El contenedor corre como root (sin USER)"));
  }
  for (const line of facts.addUrlLines) {
    const message = "ADD descarga una URL sin verificarla: mejor RUN con checksum";
    hits.push(warning("deployment/docker-add-url", message, line));
  }
  for (const line of facts.pipeShellLines) {
    const message = "Descarga y ejecuta un script sin verificarlo (curl | sh)";
    hits.push(warning("deployment/docker-pipe-shell", message, line));
  }
  return hits;
}

/** Imágenes de Google con lo justo para arrancar: el catálogo no las trae. */
const DISTROLESS = "gcr.io/distroless/";

/** Imagen base para el mensaje: nombre del catálogo y versión segura, nunca el texto del repo. */
function describeBase(base: BaseImage | undefined, catalog: TechCatalog): string {
  if (base === undefined || base.kind === "unknown" || base.kind === "stage") {
    return "imagen base con variables";
  }
  if (base.kind === "scratch") return "sin imagen base (scratch)";
  const match = catalog.fromDependencies("docker", [base.full, base.short])[0];
  if (match === undefined) {
    if (base.full.startsWith(DISTROLESS)) return "imagen base mínima (distroless)";
    return "imagen base fuera de nuestro catálogo (no es un problema)";
  }
  const version = base.tag === "latest" ? undefined : safeVersion(base.tag);
  return `imagen base ${match.name}${version === undefined ? "" : ` ${version}`}`;
}

function isUnpinned(base: BaseImage): boolean {
  return base.kind === "image" && !base.digest && (base.tag === undefined || base.tag === "latest");
}

// ---------------------------------------------------------------------------
// Workflows (E3) y destinos (E4)
// ---------------------------------------------------------------------------

function workflow(text: string, filePath: string, input: Visit, state: State): void {
  const facts = readWorkflow(text);
  if (facts === undefined) return;
  const { system, owners } = input;
  const hit = (verdict: RuleVerdict, message: string, line?: number) =>
    state.hits.push({ ...verdict, owner: system, message, path: filePath, line });
  const triggers = facts.triggers.length > 0 ? ` (${facts.triggers.join(", ")})` : "";
  hit(
    { ruleId: "deployment/workflow", severity: "ok" },
    `GitHub Actions: ${plural(facts.jobs, "job", "jobs")}${triggers}`,
  );
  // `pull_request_target` corre con secretos ante PRs de forks: es grave si además hace checkout
  // (puede ejecutar el código del PR); sin checkout (etiquetar, comentar) es un aviso.
  if (facts.pullRequestTarget) {
    const line = lineOf(text, "pull_request_target");
    if (facts.checksOut) {
      const message =
        "pull_request_target con checkout: puede ejecutar código de forks con secretos";
      hit({ ruleId: "deployment/pull-request-target", severity: "error" }, message, line);
    } else {
      const message = "Workflow con pull_request_target: corre con secretos ante PRs de forks";
      hit({ ruleId: "deployment/pull-request-target", severity: "warn" }, message, line);
    }
  }
  if (facts.missingPermissions) {
    const message = "Workflow sin permissions: el token tiene los permisos por defecto";
    hit({ ruleId: "deployment/workflow-permissions", severity: "warn" }, message);
  }
  if (facts.unpinnedActions > 0) {
    const count = plural(facts.unpinnedActions, "acción", "acciones");
    hit(
      { ruleId: "deployment/unpinned-action", severity: "warn" },
      `${count} de terceros sin fijar por SHA`,
    );
  }
  if (facts.pushesImage)
    hit({ ruleId: "deployment/image-push", severity: "ok" }, "Publica una imagen de contenedor");
  for (const { target, directory, service: key } of facts.deployments) {
    const from = directoryOwner(directory, owners) ?? system;
    const service = key === undefined ? undefined : input.catalog.byKey(key)?.name;
    state.deploys.push({ from, target, service });
    state.hits.push({
      owner: from,
      ruleId: "deployment/deploy",
      severity: "ok",
      message: `Despliega en ${target.name}${service === undefined ? "" : ` (${service})`}`,
      path: filePath,
    });
  }
}

/** Contenedor de una carpeta de trabajo (`apps/web` → `app:apps/web`). Sin carpeta, ninguno. */
function directoryOwner(
  directory: string | undefined,
  owners: readonly Container[],
): string | undefined {
  if (directory === undefined) return undefined;
  return ownerOf(directory === "" ? "" : `${directory}/`, owners);
}

/** Primera línea que contiene la palabra, para ubicar el aviso. */
function lineOf(text: string, word: string): number | undefined {
  const index = text.indexOf(word);
  if (index === -1) return undefined;
  let line = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) line++;
  return line;
}

// ---------------------------------------------------------------------------
// Infraestructura como código (E5)
// ---------------------------------------------------------------------------

function iacCount(iac: State["iac"], owner: string, tool: IacTool): IacCount {
  let byTool = iac.get(owner);
  if (byTool === undefined) {
    byTool = new Map();
    iac.set(owner, byTool);
  }
  let entry = byTool.get(tool);
  if (entry === undefined) {
    entry = { files: 0, providers: new Set() };
    byTool.set(tool, entry);
  }
  return entry;
}

/** Proveedores conocidos de un `.tf` (`provider "aws"`, `source = "hashicorp/aws"`). */
function terraformProviders(text: string, entry: IacCount): void {
  for (const line of text.split("\n")) {
    const type =
      TERRAFORM_PROVIDER_BLOCK.exec(line)?.[1] ?? TERRAFORM_PROVIDER_SOURCE.exec(line)?.[1];
    const label = type === undefined ? undefined : TERRAFORM_PROVIDERS.get(type.toLowerCase());
    if (label !== undefined) entry.providers.add(label);
  }
}

function iacHits(iac: State["iac"]): Hit[] {
  const hits: Hit[] = [];
  for (const [owner, byTool] of [...iac].toSorted(([a], [b]) => compare(a, b))) {
    for (const [tool, { files, providers }] of [...byTool].toSorted(([a], [b]) => compare(a, b))) {
      const known = [...providers].toSorted(compare);
      hits.push({
        owner,
        ruleId: `deployment/iac-${tool}`,
        severity: "ok",
        message: `${IAC_LABELS[tool]}: ${plural(files, "archivo", "archivos")}${known.length > 0 ? ` (${known.join(", ")})` : ""}`,
      });
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

function toResult(
  state: State,
  source: string,
  limits: CodeLimits,
  diagnostics: Pick<Diagnostics, "warn">,
): LensResult {
  let truncated = false;
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const perNode = new Map<string, number>();
  for (const hit of state.hits) {
    const key = [hit.owner, hit.ruleId, hit.path ?? "", hit.line ?? 0, hit.message].join("\0");
    if (seen.has(key)) continue;
    seen.add(key);
    const used = perNode.get(hit.owner) ?? 0;
    perNode.set(hit.owner, used + 1);
    if (used === limits.maxFindingsPerNode) {
      diagnostics.warn("code-limit", `${hit.owner}: máximo ${limits.maxFindingsPerNode} hallazgos`);
      truncated = true;
    }
    if (used >= limits.maxFindingsPerNode) continue;
    findings.push({
      nodeId: hit.owner,
      lens: "deployment",
      severity: hit.severity,
      message: hit.message,
      ruleId: hit.ruleId,
      ...(hit.path === undefined
        ? {}
        : {
            location: {
              repo: source,
              path: hit.path,
              ...(hit.line === undefined ? {} : { line: hit.line }),
            },
          }),
    });
  }

  // Un nodo `cloud:<slug>` por destino usado y una arista `deploy` por origen y destino.
  const targets = new Map<string, { target: DeployTarget; services: Set<string> }>();
  const edges: Edge[] = [];
  const edgeKeys = new Set<string>();
  for (const { from, target, service } of state.deploys) {
    const to = makeId("cloud", target.slug);
    const entry = targets.get(to) ?? { target, services: new Set<string>() };
    if (service !== undefined) entry.services.add(service);
    targets.set(to, entry);
    if (edgeKeys.has(`${from}\0${to}`)) continue;
    edgeKeys.add(`${from}\0${to}`);
    edges.push({ from, to, kind: "deploy", label: "Deploy" });
  }
  const nodes: NodeDraft[] = [...targets]
    .toSorted(([a], [b]) => compare(a, b))
    .map(([id, { target, services }]) => {
      const node: NodeDraft = { id, kind: "cloud", name: target.name };
      if (services.size > 0) {
        node.tech = [...services].toSorted(compare).map((name): Tech => ({ name }));
      }
      return node;
    });
  return {
    nodes,
    edges: edges.toSorted((a, b) => compare(a.from, b.from) || compare(a.to, b.to)),
    findings,
    truncated,
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
