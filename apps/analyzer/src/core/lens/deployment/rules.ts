/**
 * Reglas de la lente de despliegue como datos (ADR-031). Todo lo que llega al grafo sale de estas
 * listas cerradas: nombres de destino, de herramienta y de proveedor. Nada del repo se copia.
 */

/** Destino de despliegue: se dibuja como un nodo `cloud:<slug>` en el nivel 1 (E4). */
export interface DeployTarget {
  slug: string;
  name: string;
  /** Acciones de GitHub (`dueño/repo`, en minúsculas) que despliegan ahí. */
  actions: readonly string[];
  /** Comandos de un `run:` que despliegan ahí. Patrones lineales, sin retroceso anidado. */
  commands: readonly RegExp[];
  /** Archivos de configuración de la plataforma (por nombre exacto). */
  configFiles: readonly string[];
  /**
   * Servicio concreto de la nube según la acción o el comando (Cloud Run, Pages…). `key` es una
   * clave del catálogo, que da el nombre; si nada coincide, solo se sabe la nube.
   */
  services?: readonly DeployService[] | undefined;
}

/** Servicio de una nube que delata una acción o un comando de despliegue. */
export interface DeployService {
  key: string;
  actions?: readonly string[] | undefined;
  commands?: readonly RegExp[] | undefined;
  /** Entrada `with:` de una acción del destino que delata el servicio (`command: pages deploy`). */
  inputs?: readonly { name: string; pattern: RegExp }[] | undefined;
}

export const DEPLOY_TARGETS: readonly DeployTarget[] = [
  {
    slug: "aws",
    name: "AWS",
    actions: [
      "aws-actions/amazon-ecs-deploy-task-definition",
      "aws-actions/aws-cloudformation-github-deploy",
      "aws-actions/aws-lambda-deploy",
    ],
    commands: [
      /\baws\s+(?:s3\s+(?:sync|cp)|ecs\s+update-service|lambda\s+update-function-code|cloudformation\s+deploy|deploy\s+push)\b/,
      /\b(?:cdk|sam)\s+deploy\b/,
      /\bcopilot\s+(?:(?:svc|job|app)\s+)?deploy\b/,
    ],
    configFiles: ["cdk.json", "samconfig.toml", "copilot.yml"],
    services: [
      {
        key: "aws.ecs",
        actions: ["aws-actions/amazon-ecs-deploy-task-definition"],
        commands: [/\baws\s+ecs\s+update-service\b/],
      },
      {
        key: "aws.lambda",
        actions: ["aws-actions/aws-lambda-deploy"],
        commands: [/\baws\s+lambda\s+update-function-code\b/, /\bsam\s+deploy\b/],
      },
      {
        key: "aws.cloudformation",
        actions: ["aws-actions/aws-cloudformation-github-deploy"],
        commands: [/\baws\s+cloudformation\s+deploy\b/],
      },
      { key: "aws.s3", commands: [/\baws\s+s3\s+(?:sync|cp)\b/] },
    ],
  },
  {
    slug: "azure",
    name: "Azure",
    actions: [
      "azure/webapps-deploy",
      "azure/functions-action",
      "azure/static-web-apps-deploy",
      "azure/container-apps-deploy-action",
    ],
    commands: [
      /\baz\s+(?:webapp|functionapp|containerapp|staticwebapp)\s+(?:deploy|up|create|update)\b/,
    ],
    configFiles: ["azure.yaml"],
  },
  {
    slug: "cloudflare",
    name: "Cloudflare",
    actions: ["cloudflare/wrangler-action", "cloudflare/pages-action"],
    commands: [/\bwrangler\s+(?:deploy|publish|pages\s+deploy|versions\s+deploy)\b/],
    configFiles: ["wrangler.json", "wrangler.jsonc", "wrangler.toml"],
    services: [
      {
        key: "cloudflare.pages",
        actions: ["cloudflare/pages-action"],
        commands: [/\bwrangler\s+pages\s+deploy\b/],
        inputs: [{ name: "command", pattern: /^\s*pages\s+deploy\b/ }],
      },
      {
        key: "cloudflare.workers",
        commands: [/\bwrangler\s+(?:deploy|publish|versions\s+deploy)\b/],
      },
    ],
  },
  {
    slug: "fly",
    name: "Fly.io",
    actions: ["superfly/flyctl-actions"],
    commands: [/\bfly(?:ctl)?\s+deploy\b/],
    configFiles: ["fly.toml"],
  },
  {
    slug: "github-pages",
    name: "GitHub Pages",
    actions: [
      "actions/deploy-pages",
      "peaceiris/actions-gh-pages",
      "jamesives/github-pages-deploy-action",
    ],
    commands: [/\bgh-pages\s+-d\b/],
    configFiles: [],
  },
  {
    slug: "google-cloud",
    name: "Google Cloud",
    actions: [
      "google-github-actions/deploy-cloudrun",
      "google-github-actions/deploy-appengine",
      "google-github-actions/deploy-cloud-functions",
    ],
    commands: [/\bgcloud\s+(?:run|app|functions)\s+deploy\b/],
    configFiles: [],
    services: [
      {
        key: "gcp.cloudrun",
        actions: ["google-github-actions/deploy-cloudrun"],
        commands: [/\bgcloud\s+run\s+deploy\b/],
      },
      {
        key: "gcp.appengine",
        actions: ["google-github-actions/deploy-appengine"],
        commands: [/\bgcloud\s+app\s+deploy\b/],
      },
      {
        key: "gcp.functions",
        actions: ["google-github-actions/deploy-cloud-functions"],
        commands: [/\bgcloud\s+functions\s+deploy\b/],
      },
    ],
  },
  {
    slug: "firebase",
    name: "Firebase",
    actions: ["firebaseextended/action-hosting-deploy", "w9jds/firebase-action"],
    commands: [/\bfirebase\s+deploy\b/],
    configFiles: ["firebase.json"],
  },
  {
    slug: "heroku",
    name: "Heroku",
    actions: ["akhileshns/heroku-deploy"],
    commands: [/\bgit\s+push\s+(?:-f\s+)?heroku\b/, /\bheroku\s+container:release\b/],
    configFiles: ["heroku.yml"],
  },
  {
    slug: "kubernetes",
    name: "Kubernetes",
    actions: ["azure/k8s-deploy"],
    commands: [/\bkubectl\s+(?:apply|rollout|set\s+image)\b/, /\bhelm\s+(?:upgrade|install)\b/],
    configFiles: [],
  },
  {
    slug: "netlify",
    name: "Netlify",
    actions: ["nwtgck/actions-netlify", "netlify/actions"],
    commands: [/\bnetlify\s+deploy\b/],
    configFiles: ["netlify.toml"],
  },
  {
    slug: "render",
    name: "Render",
    actions: [],
    commands: [],
    configFiles: ["render.yaml"],
  },
  {
    slug: "vercel",
    name: "Vercel",
    actions: ["amondnet/vercel-action"],
    commands: [/\bvercel\s+(?:deploy\b|--prod\b)/],
    configFiles: ["vercel.json"],
  },
];

/** Acciones que publican una imagen de contenedor (con `push: true`). */
export const IMAGE_PUSH_ACTIONS: ReadonlySet<string> = new Set(["docker/build-push-action"]);
export const IMAGE_PUSH_COMMAND = /\b(?:docker|podman)\s+(?:image\s+)?push\b/;

/** Dueños de acciones de primera parte: no se exige fijarlas por SHA (E3). */
export const FIRST_PARTY_OWNERS: ReadonlySet<string> = new Set(["actions", "github"]);

/** Eventos de GitHub Actions que se citan como disparadores (el resto no llega al grafo). */
export const WORKFLOW_EVENTS: ReadonlySet<string> = new Set([
  "check_run",
  "check_suite",
  "create",
  "delete",
  "deployment",
  "deployment_status",
  "issue_comment",
  "issues",
  "merge_group",
  "pull_request",
  "pull_request_review",
  "pull_request_target",
  "push",
  "registry_package",
  "release",
  "repository_dispatch",
  "schedule",
  "workflow_call",
  "workflow_dispatch",
  "workflow_run",
]);

/** `curl … | sh`: descarga y ejecuta sin comprobar. Tramo acotado entre el comando y la tubería. */
export const PIPE_TO_SHELL = /\b(?:curl|wget)\b[^|\n]{0,500}\|\s*(?:sudo\s+)?(?:ba|da|z)?sh\b/;

/** Herramientas de infraestructura como código (E5): solo se cuentan. */
export type IacTool = "terraform" | "helm" | "kustomize" | "kubernetes" | "pulumi" | "serverless";

export const IAC_LABELS: Readonly<Record<IacTool, string>> = {
  terraform: "Terraform",
  helm: "Helm",
  kustomize: "Kustomize",
  kubernetes: "Kubernetes",
  pulumi: "Pulumi",
  serverless: "Serverless Framework",
};

/** Archivos que identifican una herramienta por su nombre exacto. */
export const IAC_FILES: ReadonlyMap<string, IacTool> = new Map([
  ["Chart.yaml", "helm"],
  ["kustomization.yaml", "kustomize"],
  ["kustomization.yml", "kustomize"],
  ["Kustomization", "kustomize"],
  ["Pulumi.yaml", "pulumi"],
  ["Pulumi.yml", "pulumi"],
  ["serverless.yml", "serverless"],
  ["serverless.yaml", "serverless"],
]);

/** Carpetas cuyos YAML se cuentan como manifiestos de Kubernetes. */
export const KUBERNETES_DIRS: ReadonlySet<string> = new Set(["k8s", "kube", "kubernetes"]);

/** Proveedores de Terraform conocidos (tipo → etiqueta). Los demás solo se cuentan. */
export const TERRAFORM_PROVIDERS: ReadonlyMap<string, string> = new Map([
  ["aws", "AWS"],
  ["azurerm", "Azure"],
  ["cloudflare", "Cloudflare"],
  ["digitalocean", "DigitalOcean"],
  ["github", "GitHub"],
  ["google", "Google Cloud"],
  ["google-beta", "Google Cloud"],
  ["helm", "Helm"],
  ["heroku", "Heroku"],
  ["kubernetes", "Kubernetes"],
  ["vercel", "Vercel"],
]);

/**
 * `provider "aws" {` o `source = "hashicorp/aws"` (también en línea: `aws = { source = … }`).
 * Grupos acotados, sin retroceso anidado.
 */
export const TERRAFORM_PROVIDER_BLOCK = /^\s*provider\s+"([A-Za-z0-9_-]{1,40})"/;
export const TERRAFORM_PROVIDER_SOURCE =
  /\bsource\s*=\s*"(?:[A-Za-z0-9.-]{1,100}\/)?[A-Za-z0-9_-]{1,40}\/([A-Za-z0-9_-]{1,40})"/;
