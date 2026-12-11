import { describe, expect, it } from "vitest";
import {
  isDockerImageName,
  isNpmName,
  MAX_DEPENDENCY_NAMES,
  sanitizeDependencyNames,
} from "./catalog.ts";
import { BACKEND_KEYS, FRONTEND_KEYS, inferContainerKind } from "./kind.ts";
import { loadStackAnalyserCatalog } from "./stack-analyser.ts";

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
    ].filter((key) => catalog.byKey(key) === undefined);
    expect(missing).toEqual([]);
  });

  it("responde rápido con la entrada máxima (las reglas son expresiones regulares)", async () => {
    const catalog = await loadStackAnalyserCatalog();
    const names = Array.from({ length: MAX_DEPENDENCY_NAMES }, (_, i) => `${"a".repeat(200)}-${i}`);
    const start = performance.now();
    catalog.fromDependencies("npm", names);
    expect(performance.now() - start).toBeLessThan(2000);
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
