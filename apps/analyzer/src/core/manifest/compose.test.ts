import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { MAX_PORTS, normalizeImage, parseCompose } from "./compose.ts";

const one = (yaml: string, name = "app") => parseCompose(yaml)?.get(name);
const dockerfile = (build: string) => one(`services:\n  app:\n    build: ${build}\n`)?.dockerfile;

describe("parseCompose (ADR-016)", () => {
  it("lee image, build, ports y dependencias", () => {
    const services = parseCompose(
      [
        "services:",
        "  api:",
        "    build: ./api",
        "    ports: ['8080:80', '127.0.0.1:9229:9229']",
        "    depends_on: [db, cache]",
        "    links: ['cache:redis']",
        "  db:",
        "    image: postgres:16",
        "  cache:",
        "",
      ].join("\n"),
    );
    expect(services).toEqual(
      new Map([
        [
          "api",
          {
            buildContext: "./api",
            ports: ["8080→80", "9229→9229"],
            dependsOn: [
              { service: "db", via: "depends_on" },
              { service: "cache", via: "depends_on" },
              { service: "cache", via: "links" },
            ],
          },
        ],
        ["db", { image: "postgres:16", ports: [], dependsOn: [] }],
        ["cache", { ports: [], dependsOn: [] }],
      ]),
    );
  });

  it("acepta depends_on en forma de objeto y build en forma de objeto", () => {
    const service = one(
      "services:\n  app:\n    build: {context: web, dockerfile: Dockerfile}\n    depends_on:\n      db: {condition: service_healthy}\n",
    );
    expect(service?.buildContext).toBe("web");
    expect(service?.dependsOn).toEqual([{ service: "db", via: "depends_on" }]);
    expect(one("services:\n  app:\n    build: {dockerfile: x}\n")?.buildContext).toBe(".");
  });

  it("dockerfile solo si es una ruta local y el build es local", () => {
    expect(dockerfile("{context: ., dockerfile: backend/Dockerfile}")).toBe("backend/Dockerfile");
    expect(dockerfile("{dockerfile: 'C:/x/Dockerfile'}")).toBeUndefined();
    expect(dockerfile("{dockerfile: '${DOCKERFILE}'}")).toBeUndefined();
    expect(dockerfile("{dockerfile: 3}")).toBeUndefined();
    expect(dockerfile("./api")).toBeUndefined();
    expect(dockerfile("{context: 'https://x/y.git', dockerfile: a/Dockerfile}")).toBeUndefined();
  });

  it("ignora build remotos o con variables", () => {
    expect(
      one("services:\n  app:\n    build: https://github.com/a/b.git\n")?.buildContext,
    ).toBeUndefined();
    expect(
      one("services:\n  app:\n    build: 'git@github.com:a/b.git'\n")?.buildContext,
    ).toBeUndefined();
    expect(one("services:\n  app:\n    build: ${CTX}\n")?.buildContext).toBeUndefined();
  });

  it.each([
    [["80"], ["80"]],
    [[80], ["80"]],
    [["53:53/udp"], ["53→53/udp"]],
    [["3000-3005:3000-3005"], ["3000-3005→3000-3005"]],
    [["[::1]:8080:80"], ["8080→80"]],
    [[{ target: 80, published: "8080", protocol: "tcp" }], ["8080→80"]],
    [[{ target: 5432 }], ["5432"]],
    [["${PORT}:80", "0:80", "70000", "80:80/http", "abc", { target: "x" }], []],
    [["5:3-1"], []],
  ])("puertos %j → %j", (ports, expected) => {
    const yaml = `services:\n  app:\n    ports: ${JSON.stringify(ports)}\n`;
    expect(one(yaml)?.ports).toEqual(expected);
  });

  it("limita los puertos por servicio y quita repetidos", () => {
    const ports = Array.from({ length: 50 }, (_, i) => String(1000 + i));
    const yaml = `services:\n  app:\n    ports: ${JSON.stringify(["80", "80", ...ports])}\n`;
    expect(one(yaml)?.ports).toHaveLength(MAX_PORTS);
    expect(one(yaml)?.ports.filter((p) => p === "80")).toHaveLength(1);
  });

  it("nunca lee environment, env_file, secrets, command ni labels", () => {
    const service = one(
      [
        "services:",
        "  app:",
        "    image: node",
        `    environment: {TOKEN: ${FAKE_SECRET}}`,
        "    env_file: .env",
        `    command: ['--token', '${FAKE_SECRET}']`,
        `    labels: {secreto: ${FAKE_SECRET}}`,
        "",
      ].join("\n"),
    );
    expect(JSON.stringify(service)).not.toContain(FAKE_SECRET);
    expect(Object.keys(service ?? {}).toSorted()).toEqual(["dependsOn", "image", "ports"]);
  });

  it("descarta nombres de servicio no válidos y archivos que no son compose", () => {
    expect([...(parseCompose("services:\n  'mal nombre': {}\n  ok: {}\n")?.keys() ?? [])]).toEqual([
      "ok",
    ]);
    expect(parseCompose("version: '3'\n")).toBeUndefined();
    expect(parseCompose("services: [a, b]\n")).toBeUndefined();
    expect(parseCompose("services:\n  a: !!js/function 'x'\n")).toBeUndefined();
    expect(parseCompose("{ roto")).toBeUndefined();
  });
});

describe("normalizeImage", () => {
  it.each([
    ["postgres", { full: "postgres", short: "postgres" }],
    ["postgres:16-alpine", { full: "postgres", short: "postgres", tag: "16-alpine" }],
    ["library/redis:7", { full: "library/redis", short: "redis", tag: "7" }],
    [
      "docker.io/library/postgres:16@sha256:abc",
      { full: "docker.io/library/postgres", short: "postgres", tag: "16" },
    ],
    ["ghcr.io/org/app", { full: "ghcr.io/org/app", short: "org/app" }],
    ["localhost:5000/app:1.0", { full: "localhost:5000/app", short: "app", tag: "1.0" }],
    ["bitnami/postgresql", { full: "bitnami/postgresql", short: "bitnami/postgresql" }],
    ["Postgres", { full: "postgres", short: "postgres" }],
  ])("%s", (image, expected) => {
    expect(normalizeImage(image)).toEqual(expected);
  });

  it("descarta imágenes con variables o vacías", () => {
    expect(normalizeImage("postgres:${PG_VERSION}")).toBeUndefined();
    expect(normalizeImage("${IMAGE}")).toBeUndefined();
    expect(normalizeImage("  ")).toBeUndefined();
  });
});
