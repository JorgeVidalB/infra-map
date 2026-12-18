/**
 * Huellas que faltan en el catálogo de `stack-analyser` (tarea 6A.3, ADR-040, H3).
 *
 * El catálogo trae unos 160 prefijos de variables de entorno (`STRIPE_`, `WHATSAPP_`…) y las
 * reglas de Terraform, pero no los prefijos de las nubes grandes (`AWS_`, `AZURE_`…) ni el
 * proveedor de Terraform de Neon. Como en `python-extra.ts`, la tabla es corta a propósito y un
 * test comprueba que no duplica el catálogo y que cada clave existe en él.
 */

import type { Ecosystem, TechInfo } from "./catalog.ts";

/** Prefijo de variable de entorno → clave de tecnología del catálogo. */
export const ENV_EXTRA_PREFIXES: Readonly<Record<string, string>> = {
  AWS_: "aws",
  AZURE_: "azure",
  COGNITO_: "aws.cognito",
  FLY_: "flyio",
  GCP_: "gcp",
  GOOGLE_APPLICATION_CREDENTIALS: "gcp",
  HEROKU_: "heroku",
  MAILGUN_: "mailgun",
  NEON_: "neondb",
  NETLIFY_: "netlify",
  PLANETSCALE_: "planetscale",
  POSTMARK_: "postmark",
  SENDGRID_: "sendgrid",
  VERCEL_: "vercel",
};

/**
 * Proveedor de Terraform (`registry.terraform.io/<espacio>/<nombre>`) → clave de tecnología, para
 * los que el catálogo no reconoce.
 */
export const TERRAFORM_EXTRA_PROVIDERS: Readonly<Record<string, string>> = {
  "registry.terraform.io/kislerdm/neon": "neondb",
};

/** Prefijo de tipo de recurso de Terraform → clave de tecnología, para los que faltan en el catálogo. */
export const TERRAFORM_EXTRA_RESOURCES: Readonly<Record<string, string>> = {
  aws_cognito_: "aws.cognito",
  aws_rekognition_: "aws.rekognition",
};

/**
 * Prefijos que los frameworks ponen a las variables que llegan al navegador (`VITE_POSTHOG_KEY`,
 * `NEXT_PUBLIC_STRIPE_KEY`): se quitan antes de buscar el prefijo del servicio.
 */
export const FRAMEWORK_ENV_PREFIXES: readonly string[] = [
  "EXPO_PUBLIC_",
  "GATSBY_",
  "NEXT_PUBLIC_",
  "NUXT_PUBLIC_",
  "PUBLIC_",
  "REACT_APP_",
  "VITE_",
  "VUE_APP_",
];

/** Tecnologías propias que no son de un lenguaje concreto. Las claves no deben existir en el catálogo. */
export const CATALOG_EXTRA_TECHS: Readonly<Record<string, Omit<TechInfo, "key">>> = {
  // Las librerías cliente de Amplify (auth, UI, liveness): uso de AWS, no su hosting.
  "aws.amplify": { name: "AWS Amplify (librería)", type: "cloud" },
};

/**
 * Correcciones del catálogo: en ese ecosistema y con esa dependencia, una clave se cambia por
 * otra. El catálogo toma cualquier paquete npm de Amplify por Amplify Hosting; el hosting solo
 * se sabe por Terraform (`aws_amplify_*`) o por `amplify.yml`.
 */
export const CATALOG_CORRECTIONS: readonly {
  ecosystem: Ecosystem;
  dependency: RegExp;
  from: string;
  to: string;
}[] = [
  {
    ecosystem: "npm",
    dependency: /^(?:aws-amplify|@aws-amplify\/[a-z0-9._-]+)$/,
    from: "aws.amplifyhosting",
    to: "aws.amplify",
  },
];
