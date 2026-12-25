import { describe, expect, it } from "vitest";
import {
  goModuleBase,
  isEnvName,
  isTerraformResource,
  isDockerImageName,
  isGoModulePath,
  isNpmName,
  isPythonName,
  MAX_DEPENDENCY_NAMES,
  normalizePythonName,
  sanitizeDependencyNames,
} from "./catalog.ts";
import { BACKEND_KEYS, FRONTEND_KEYS, inferContainerKind, versionDescribesTech } from "./kind.ts";
import {
  CATALOG_CORRECTIONS,
  CATALOG_EXTRA_TECHS,
  ENV_EXTRA_PREFIXES,
  TERRAFORM_EXTRA_PROVIDERS,
  TERRAFORM_EXTRA_RESOURCES,
} from "./footprints-extra.ts";
import { GO_EXTRA_DEPENDENCIES, GO_EXTRA_TECHS } from "./go-extra.ts";
import { PYTHON_EXTRA_DEPENDENCIES, PYTHON_EXTRA_TECHS } from "./python-extra.ts";
import {
  corrected,
  envKeys,
  envPrefixIndex,
  loadStackAnalyserCatalog,
  MIN_ENV_PREFIX_LENGTH,
  pythonIndex,
} from "./stack-analyser.ts";

describe("catálogo de stack-analyser (ADR-013)", () => {
  // Primero: mide la carga del módulo, que es cuando el paquete podría escribir algo.
  it("no escribe en stdout al cargar ni al consultar (stdout es del grafo)", async () => {
    const writes: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      const catalog = await loadStackAnalyserCatalog();
      catalog.fromDependencies("npm", ["react", "express", "pg", "no-existe-este-paquete"]);
      catalog.byKey("nodejs");
      // Su logger está silenciado: ni un mensaje informativo llega a stdout.
      const { l } = await import("@specfy/stack-analyser/dist/common/log.js");
      l.info("mensaje de prueba");
      l.log("mensaje de prueba");
    } finally {
      process.stdout.write = original;
    }
    expect(writes).toEqual([]);
  });

  it("carga una sola vez", async () => {
    expect(await loadStackAnalyserCatalog()).toBe(await loadStackAnalyserCatalog());
  });

  it("traduce dependencias npm a tecnologías, sin repetir y en orden", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const matches = catalog.fromDependencies("npm", [
      "react-dom",
      "react",
      "next",
      "pg",
      "@aws-sdk/client-s3",
      "react",
    ]);
    expect(matches.map((m) => [m.key, m.name, m.dependency])).toEqual([
      ["aws", "AWS", "@aws-sdk/client-s3"],
      ["aws.s3", "AWS S3", "@aws-sdk/client-s3"],
      ["nextjs", "Next.js", "next"],
      ["postgresql", "Postgres", "pg"],
      ["react", "React", "react"],
    ]);
  });

  it("ignora nombres no válidos o demasiado largos", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const long = `react${"a".repeat(300)}`;
    expect(catalog.fromDependencies("npm", ["React", " react", "../react", long, ""])).toEqual([]);
  });

  it("da la información de una clave y nada para claves inexistentes", async () => {
    const catalog = await loadStackAnalyserCatalog();
    expect(catalog.byKey("nodejs")).toEqual({ key: "nodejs", name: "NodeJS", type: "runtime" });
    expect(catalog.byKey("no-existe")).toBeUndefined();
    expect(catalog.byKey("__proto__")).toBeUndefined();
    expect(catalog.byKey("constructor")).toBeUndefined();
  });

  it("las claves de la tabla de tipos existen en el catálogo (revisar al actualizarlo)", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const missing = [
      ...FRONTEND_KEYS,
      ...BACKEND_KEYS,
      "nodejs",
      "npm",
      "pnpm",
      "yarn",
      "bunsh",
      "python",
      "poetry",
      "uv",
      ...Object.values(PYTHON_EXTRA_DEPENDENCIES),
    ].filter((key) => catalog.byKey(key) === undefined);
    expect(missing).toEqual([]);
  });

  it("la versión de un servicio remoto no se toma de su cliente (3.8, P2–P3)", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const describes = (key: string) => {
      const tech = catalog.byKey(key);
      if (!tech) throw new Error(`${key} no está en el catálogo`);
      return versionDescribesTech(tech);
    };
    const services = [
      "postgresql",
      "redis",
      "elasticsearch",
      "rabbitmq",
      "aws",
      "sentry",
      "stripe",
    ];
    const libraries = ["nextjs", "express", "django", "react", "prisma", "vite"];
    expect(services.filter(describes)).toEqual([]);
    expect(libraries.filter((key) => !describes(key))).toEqual([]);
  });

  it("responde rápido con la entrada máxima (las reglas son expresiones regulares)", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const names = Array.from({ length: MAX_DEPENDENCY_NAMES }, (_, i) => `${"a".repeat(200)}-${i}`);
    // CPU y no reloj: en la CI, los demás tests en paralelo lo duplicaban sin que cambiara el trabajo.
    const start = process.cpuUsage();
    catalog.fromDependencies("npm", names);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(2000);
  });
});

describe("catálogo de imágenes Docker", () => {
  it("traduce imágenes conocidas", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = (image: string) => catalog.fromDependencies("docker", [image]).map((m) => m.key);
    expect(keys("postgres")).toEqual(["postgresql"]);
    expect(keys("bitnami/kafka")).toEqual(["apache_kafka"]);
    expect(keys("ghcr.io/acme/app")).toEqual([]);
  });

  it("isDockerImageName", () => {
    expect(isDockerImageName("postgres")).toBe(true);
    expect(isDockerImageName("localhost:5000/org/app")).toBe(true);
    expect(isDockerImageName("Postgres")).toBe(false);
    expect(isDockerImageName("postgres:16")).toBe(false);
    expect(isDockerImageName("a".repeat(256))).toBe(false);
    const start = performance.now();
    isDockerImageName(`${"a-".repeat(120)}!`);
    isDockerImageName(`${"a.".repeat(120)}/!`);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("catálogo Python (tarea 3.5, ADR-017, G5)", () => {
  it("compara nombres normalizados (PEP 503): mayúsculas, guiones y puntos dan igual", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = (name: string) => catalog.fromDependencies("python", [name]).map((m) => m.key);
    for (const name of ["Django", "django", "DJANGO"]) expect(keys(name)).toEqual(["django"]);
    for (const name of ["SQLAlchemy", "sqlalchemy"]) expect(keys(name)).toEqual(["sqlalchemy"]);
    for (const name of ["sentry_sdk", "sentry-sdk", "Sentry.SDK"]) {
      expect(keys(name)).toEqual(["sentry"]);
    }
    expect(keys("PyMySQL")).toEqual(["mysql"]);
    expect(catalog.fromDependencies("python", ["Django"])[0]?.dependency).toBe("django");
  });

  it("completa el catálogo con la tabla propia (Flask, FastAPI, drivers)", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const matches = catalog.fromDependencies("python", [
      "Flask",
      "fastapi",
      "psycopg2-binary",
      "redis",
      "pika",
      "no-existe-este-paquete",
    ]);
    expect(matches.map((m) => [m.key, m.name, m.type])).toEqual([
      ["fastapi", "FastAPI", "framework"],
      ["flask", "Flask", "framework"],
      ["postgresql", "Postgres", "db"],
      ["rabbitmq", "RabbitMQ", "queue"],
      ["redis", "Redis", "db"],
    ]);
  });

  it("la tabla propia no duplica el catálogo (revisar al actualizar stack-analyser)", async () => {
    const { dependencies, tech } = await import("@specfy/stack-analyser");
    const fromCatalog = new Set(
      dependencies.list.python.map((r) => normalizePythonName(r.match.source.slice(1, -1))),
    );
    const duplicated = Object.keys(PYTHON_EXTRA_DEPENDENCIES).filter((n) => fromCatalog.has(n));
    expect(duplicated).toEqual([]);
    const known: Readonly<Record<string, unknown>> = tech.indexed;
    expect(Object.keys(PYTHON_EXTRA_TECHS).filter((key) => Object.hasOwn(known, key))).toEqual([]);
    expect(Object.keys(PYTHON_EXTRA_DEPENDENCIES).every((n) => n === normalizePythonName(n))).toBe(
      true,
    );
  });

  it("Go: el catálogo y la tabla propia reconocen SDKs, frameworks y drivers", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = catalog
      .fromDependencies("golang", [
        "github.com/gin-gonic/gin",
        "github.com/aws/aws-sdk-go-v2/service/s3",
        "github.com/aws/aws-sdk-go-v2/service/rekognition",
        "github.com/jackc/pgx/v5",
        "gorm.io/gorm",
        "../fuera",
        "github.com/x//y",
      ])
      .map((match) => [match.key, match.dependency]);
    expect(keys).toEqual([
      ["aws.rekognition", "github.com/aws/aws-sdk-go-v2/service/rekognition"],
      ["aws.s3", "github.com/aws/aws-sdk-go-v2/service/s3"],
      ["gin", "github.com/gin-gonic/gin"],
      ["gorm", "gorm.io/gorm"],
      ["postgresql", "github.com/jackc/pgx/v5"],
    ]);
    expect(catalog.byKey("gin")?.name).toBe("Gin");
  });

  it("Go: la tabla propia no duplica el catálogo (revisar al actualizar stack-analyser)", async () => {
    const { dependencies, tech } = await import("@specfy/stack-analyser");
    for (const [module, key] of Object.entries(GO_EXTRA_DEPENDENCIES)) {
      expect([...dependencies.detect([module], "golang").keys()]).not.toContain(key);
      expect(goModuleBase(module)).toBe(module);
    }
    const known: Readonly<Record<string, unknown>> = tech.indexed;
    expect(Object.keys(GO_EXTRA_TECHS).filter((key) => Object.hasOwn(known, key))).toEqual([]);
  });

  it("Go: valida rutas de módulo y quita la versión mayor", () => {
    expect(isGoModulePath("github.com/gin-gonic/gin")).toBe(true);
    expect(isGoModulePath("golang.org/x/net")).toBe(true);
    expect(isGoModulePath("github.com/a/../b")).toBe(false);
    expect(isGoModulePath("github.com/a b")).toBe(false);
    expect(isGoModulePath("/abs")).toBe(false);
    expect(goModuleBase("github.com/jackc/pgx/v5")).toBe("github.com/jackc/pgx");
    expect(goModuleBase("gopkg.in/yaml.v3")).toBe("gopkg.in/yaml");
    expect(goModuleBase("github.com/gin-gonic/gin")).toBe("github.com/gin-gonic/gin");
  });

  it("pythonIndex suma la tabla propia e ignora reglas que no son nombres literales", () => {
    const index = pythonIndex([
      { match: /^Foo_Bar$/, tech: "foo" },
      { match: /^foo-bar$/, tech: "foo" },
      { match: /^bar.*$/, tech: "bar" },
    ]);
    expect(index.get("foo-bar")).toEqual(["foo"]);
    expect(index.has("bar")).toBe(false);
    expect(index.get("flask")).toEqual(["flask"]);
  });

  it("todas las reglas Python del catálogo son nombres literales", async () => {
    const { dependencies } = await import("@specfy/stack-analyser");
    const literal = /^\^[A-Za-z0-9._-]+\$$/;
    expect(dependencies.list.python.filter((r) => !literal.test(r.match.source))).toEqual([]);
  });

  it("isPythonName y normalizePythonName (PEP 508, PEP 503)", () => {
    expect(isPythonName("Django")).toBe(true);
    expect(isPythonName("zope.interface")).toBe(true);
    expect(isPythonName("a")).toBe(true);
    expect(isPythonName("-a")).toBe(false);
    expect(isPythonName("a-")).toBe(false);
    expect(isPythonName("a b")).toBe(false);
    expect(isPythonName("@scope/a")).toBe(false);
    expect(isPythonName("a".repeat(101))).toBe(false);
    expect(normalizePythonName("Foo__Bar.-baz")).toBe("foo-bar-baz");
    expect(sanitizeDependencyNames("python", ["Django", "django", "x y", "Flask"])).toEqual([
      "django",
      "flask",
    ]);
    const start = performance.now();
    isPythonName(`${"a-".repeat(49)}!`);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("sanitizeDependencyNames", () => {
  it("filtra, quita repetidos, ordena y recorta", () => {
    expect(sanitizeDependencyNames("npm", ["b", "a", "b", "@s/c", "Mal", "x y"])).toEqual([
      "@s/c",
      "a",
      "b",
    ]);
    const many = Array.from({ length: MAX_DEPENDENCY_NAMES + 10 }, (_, i) => `p${i}`);
    expect(sanitizeDependencyNames("npm", many)).toHaveLength(MAX_DEPENDENCY_NAMES);
  });

  it("isNpmName sigue las reglas de npm", () => {
    expect(isNpmName("@infra-map/analyzer")).toBe(true);
    expect(isNpmName("lodash.merge")).toBe(true);
    expect(isNpmName("UPPER")).toBe(false);
    expect(isNpmName("@scope/")).toBe(false);
    expect(isNpmName("a".repeat(215))).toBe(false);
  });
});

/** Tecnología mínima para probar la heurística de tipos. */
const t = (key: string, type = "tool") => ({ key, name: key, type });

describe("inferContainerKind (ADR-014, D2)", () => {
  it("frontend si hay una interfaz", () => {
    expect(inferContainerKind([t("react", "ui_framework")])).toBe("frontend");
    expect(inferContainerKind([t("astro", "ssg")])).toBe("frontend");
    expect(inferContainerKind([t("nextjs", "framework"), t("prisma", "orm")])).toBe("frontend");
  });

  it("backend si hay un servidor o acceso a datos", () => {
    expect(inferContainerKind([t("express")])).toBe("backend");
    expect(inferContainerKind([t("postgresql", "db")])).toBe("backend");
    expect(inferContainerKind([t("drizzleorm", "orm")])).toBe("backend");
  });

  it("module en otro caso", () => {
    expect(inferContainerKind([])).toBe("module");
    expect(inferContainerKind([t("typebox", "validation")])).toBe("module");
  });
});

describe("huellas del catálogo (tarea 6A.3, ADR-040)", () => {
  it("variables de entorno: por prefijo, sin el del framework y nunca por uno corto", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = (names: string[]) => catalog.fromEnvNames(names).map((m) => [m.key, m.dependency]);
    expect(keys(["WHATSAPP_TOKEN", "AWS_REGION", "STRIPE_SECRET_KEY"])).toEqual([
      ["aws", "AWS_REGION"],
      ["stripe", "STRIPE_SECRET_KEY"],
      ["whatsapp", "WHATSAPP_TOKEN"],
    ]);
    expect(keys(["VITE_POSTHOG_KEY", "NEXT_PUBLIC_SENTRY_DSN"])).toEqual([
      ["posthog", "VITE_POSTHOG_KEY"],
      ["sentry", "NEXT_PUBLIC_SENTRY_DSN"],
    ]);
    // `DD_` (3 caracteres) dice demasiado poco; `MATOMO` no reconoce `MATOMOX`.
    expect(keys(["DD_API_KEY", "MATOMOX", "DATABASE_URL", "stripe_key", "VITE_"])).toEqual([]);
    expect(keys(["MATOMO_URL"])).toEqual([["matomo", "MATOMO_URL"]]);
  });

  it("variables de entorno: el índice ignora prefijos cortos y une los de la tabla propia", () => {
    const index = envPrefixIndex([
      { tech: "datadog", dotenv: ["DD_"] },
      { tech: "mistralai", dotenv: ["MISTRAL"] },
    ]);
    expect(index.has("DD_")).toBe(false);
    expect(index.get("AWS_")).toEqual(["aws"]);
    expect(envKeys("MISTRAL_API_KEY", index)).toEqual(["mistralai"]);
    expect(envKeys("MISTRALX", index)).toEqual([]);
  });

  it("Terraform: proveedores y recursos, con las tablas propias", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = (ecosystem: "terraform" | "terraform.resource", names: string[]) =>
      catalog.fromDependencies(ecosystem, names).map((m) => m.key);
    expect(
      keys("terraform", [
        "registry.terraform.io/hashicorp/aws",
        "registry.terraform.io/kislerdm/neon",
        "hashicorp/aws",
      ]),
    ).toEqual(["aws", "neondb"]);
    expect(
      keys("terraform.resource", [
        "aws_s3_bucket",
        "aws_cognito_user_pool",
        "aws_rekognition_collection",
        "AWS_S3",
      ]),
    ).toEqual(["aws.cognito", "aws.rekognition", "aws.s3"]);
  });

  it("valida nombres de variable y tipos de recurso", () => {
    expect(isEnvName("AWS_REGION")).toBe(true);
    expect(isEnvName("A")).toBe(false);
    expect(isEnvName("aws_region")).toBe(false);
    expect(isEnvName(`A${"B".repeat(64)}`)).toBe(false);
    expect(isTerraformResource("aws_s3_bucket")).toBe(true);
    expect(isTerraformResource("bucket")).toBe(false);
    expect(isTerraformResource("aws_s3; rm")).toBe(false);
  });

  it("las tablas propias no duplican el catálogo y sus claves existen", async () => {
    const { dependencies, rules } = await import("@specfy/stack-analyser");
    const catalog = await loadStackAnalyserCatalog();
    const fromCatalog = new Set(rules.list.flatMap((r) => r.dotenv ?? []));
    for (const [prefix, key] of Object.entries(ENV_EXTRA_PREFIXES)) {
      expect(fromCatalog.has(prefix)).toBe(false);
      expect(prefix.length).toBeGreaterThanOrEqual(MIN_ENV_PREFIX_LENGTH);
      expect(catalog.byKey(key)?.key).toBe(key);
    }
    for (const [provider, key] of Object.entries(TERRAFORM_EXTRA_PROVIDERS)) {
      expect([...dependencies.detect([provider], "terraform").keys()]).toEqual([]);
      expect(catalog.byKey(key)?.key).toBe(key);
    }
    for (const [prefix, key] of Object.entries(TERRAFORM_EXTRA_RESOURCES)) {
      const resource = `${prefix}x`;
      expect([...dependencies.detect([resource], "terraform.resource").keys()]).toEqual([]);
      expect(catalog.byKey(key)?.key).toBe(key);
    }
  });
});

describe("correcciones del catálogo", () => {
  it("las librerías npm de Amplify son AWS, no Amplify Hosting", async () => {
    const catalog = await loadStackAnalyserCatalog();
    for (const name of ["aws-amplify", "@aws-amplify/ui-react", "@aws-amplify/ui-react-liveness"]) {
      const keys = catalog.fromDependencies("npm", [name]).map((m) => m.key);
      expect(keys).toContain("aws.amplify");
      expect(keys).not.toContain("aws.amplifyhosting");
    }
    expect(catalog.byKey("aws.amplify")?.name).toBe("AWS Amplify (librería)");
  });

  it("el hosting de Amplify sigue saliendo por Terraform", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const keys = catalog
      .fromDependencies("terraform.resource", ["aws_amplify_app"])
      .map((m) => m.key);
    expect(keys).toContain("aws.amplifyhosting");
  });

  it("corrected cambia solo la clave, el ecosistema y la dependencia indicados", () => {
    expect(corrected("npm", "@aws-amplify/ui-react", ["aws.amplifyhosting", "aws"])).toEqual([
      "aws.amplify",
      "aws",
    ]);
    expect(corrected("npm", "otro", ["aws.amplifyhosting"])).toEqual(["aws.amplifyhosting"]);
    expect(corrected("terraform.resource", "aws-amplify", ["aws.amplifyhosting"])).toEqual([
      "aws.amplifyhosting",
    ]);
  });

  it("las claves propias no existen en el catálogo y las correcciones apuntan a claves conocidas", async () => {
    const { tech } = await import("@specfy/stack-analyser");
    const known: Readonly<Record<string, unknown>> = tech.indexed;
    expect(Object.keys(CATALOG_EXTRA_TECHS).filter((key) => Object.hasOwn(known, key))).toEqual([]);
    const catalog = await loadStackAnalyserCatalog();
    for (const { from, to } of CATALOG_CORRECTIONS) {
      expect(Object.hasOwn(known, from)).toBe(true);
      expect(catalog.byKey(to)?.key).toBe(to);
    }
  });
});
