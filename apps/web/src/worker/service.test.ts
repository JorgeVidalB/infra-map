import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { ROOT_VIEW } from "../graph/views.ts";
import type { GraphService } from "./protocol.ts";
import { createLocalService, handleRequest, isTrustedOrigin, parseRequest } from "./service.ts";

const asFile = (text: string) => new File([text], "graph.json", { type: "application/json" });

describe("createLocalService", () => {
  it("carga un archivo válido y devuelve la cabecera sin los nodos", async () => {
    const service = createLocalService();
    const result = await service.load({ type: "file", file: asFile(example) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.project.name).toBe("Nova Store");
    expect(result.info.summary.nodeCount).toBe(37);
    // Datos de la barra lateral (tarea 4.5): calculados una vez al cargar.
    expect(result.info.sidebar.repos.map((repo) => repo.name)).toEqual([
      "nova-web",
      "nova-api",
      "nova-infra",
    ]);
    expect(result.info.sidebar.stack.length).toBeGreaterThan(0);
    // Lentes con datos (tarea 5.4): Nova Store tiene hallazgos de las cuatro.
    expect(result.info.lenses).toEqual(["security", "communication", "data", "deployment"]);
    expect(Object.keys(result.info)).not.toContain("nodes");
  });

  it("solo marca con datos las lentes con hallazgos o aristas que resaltan (tarea 5.4)", async () => {
    const service = createLocalService();
    const result = await service.load({ type: "example", id: "infra-map" });
    // El ejemplo de infra-map tiene hallazgos de seguridad, de datos (las tablas de la API, 6.1) y
    // de despliegue (sus workflows, 5.5).
    expect(result.ok && result.info.lenses).toEqual(["security", "data", "deployment"]);
    const graph = JSON.parse(example) as { findings: unknown[] };
    graph.findings = [];
    const bare = await service.load({ type: "file", file: asFile(JSON.stringify(graph)) });
    // Sin hallazgos, las aristas bastan: `https`, `sql`, `deploy`…
    expect(bare.ok && bare.info.lenses).toEqual([
      "security",
      "communication",
      "data",
      "deployment",
    ]);
  });

  it("calcula vistas solo después de cargar un grafo válido", async () => {
    const service = createLocalService();
    expect(await service.view(ROOT_VIEW)).toBeUndefined();
    await service.load({ type: "example", id: "nova-store" });
    expect((await service.view(ROOT_VIEW))?.nodes).toHaveLength(5);
    expect(await service.view("no-existe")).toBeUndefined();
    // Un grafo inválido descarta el anterior.
    const invalid = await service.load({ type: "file", file: asFile("{}") });
    expect(invalid.ok).toBe(false);
    expect(await service.view(ROOT_VIEW)).toBeUndefined();
  });

  it("guarda cada vista calculada y la olvida al cargar otro grafo (tarea 4.3, N6)", async () => {
    const service = createLocalService();
    await service.load({ type: "example", id: "nova-store" });
    const [first, second] = await Promise.all([service.view("web"), service.view("web")]);
    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(await service.view("web")).toBe(first);
    // Una vista que no existe no se guarda, pero se sigue respondiendo igual.
    expect(await service.view("no-existe")).toBeUndefined();
    await service.load({ type: "example", id: "nova-store" });
    const again = await service.view("web");
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
  });

  it("da la ficha de un nodo solo con un grafo cargado (tarea 4.4)", async () => {
    const service = createLocalService();
    expect(await service.node("redis")).toBeUndefined();
    await service.load({ type: "example", id: "nova-store" });
    expect((await service.node("redis"))?.name).toBe("Redis");
    const data = await service.node("redis", "data");
    expect(data?.findings.map((finding) => finding.lens)).toEqual(["data"]);
    expect(await service.node("no-existe")).toBeUndefined();
  });

  it("solo abre ejemplos de la lista", async () => {
    const result = await createLocalService().load({ type: "example", id: "../../etc/passwd" });
    expect(!result.ok && result.errors[0]?.message).toBe("ejemplo desconocido");
  });

  it("no cita el contenido de un archivo que no es JSON", async () => {
    const result = await createLocalService().load({
      type: "file",
      file: asFile("CONTENIDO-PRIVADO {"),
    });
    expect(JSON.stringify(result)).not.toContain("CONTENIDO-PRIVADO");
  });
});

describe("handleRequest", () => {
  it("responde con el mismo id", async () => {
    const service = createLocalService();
    const load = await handleRequest(service, {
      id: 7,
      type: "load",
      source: { type: "example", id: "infra-map" },
    });
    expect(load).toMatchObject({ id: 7, type: "load", result: { ok: true } });
    const view = await handleRequest(service, { id: 8, type: "view", viewId: "no-existe" });
    expect(view).toEqual({ id: 8, type: "view" });
  });

  it("un fallo vuelve como error sin mensaje (ADR-009)", async () => {
    const broken: GraphService = {
      load: () => Promise.reject(new Error("SECRETO del archivo")),
      view: () => Promise.reject(new Error("SECRETO")),
      node: () => Promise.reject(new Error("SECRETO")),
      compare: () => Promise.reject(new Error("SECRETO")),
      dispose: () => {},
    };
    const response = await handleRequest(broken, {
      id: 1,
      type: "load",
      source: { type: "example", id: "nova-store" },
    });
    expect(response).toEqual({ id: 1, type: "error" });
  });
});

describe("mensajes al worker (defensa en profundidad, ADR-009)", () => {
  it("solo acepta el origen vacío de un worker dedicado o el propio", () => {
    expect(isTrustedOrigin("", "https://infra-map.example")).toBe(true);
    expect(isTrustedOrigin("https://infra-map.example", "https://infra-map.example")).toBe(true);
    expect(isTrustedOrigin("https://evil.example", "https://infra-map.example")).toBe(false);
    expect(isTrustedOrigin("null", "https://infra-map.example")).toBe(false);
  });

  it("acepta las peticiones conocidas y copia solo sus campos", () => {
    const file = asFile("{}");
    expect(parseRequest({ id: 4, type: "node", nodeId: "redis", extra: 1 })).toEqual({
      id: 4,
      type: "node",
      nodeId: "redis",
    });
    expect(parseRequest({ id: 5, type: "node", nodeId: "redis", lens: "data" })).toEqual({
      id: 5,
      type: "node",
      nodeId: "redis",
      lens: "data",
    });
    expect(parseRequest({ id: 1, type: "view", viewId: "root", extra: "x" })).toEqual({
      id: 1,
      type: "view",
      viewId: "root",
    });
    expect(parseRequest({ id: 2, type: "load", source: { type: "file", file } })).toEqual({
      id: 2,
      type: "load",
      source: { type: "file", file },
    });
    expect(
      parseRequest({ id: 3, type: "load", source: { type: "example", id: "nova-store" } }),
    ).toEqual({
      id: 3,
      type: "load",
      source: { type: "example", id: "nova-store" },
    });
  });

  it("acepta un proyecto de la API con ids UUID", () => {
    const ws = "11111111-2222-4333-8444-555555555555";
    const project = "66666666-7777-4888-9999-aaaaaaaaaaaa";
    const source = { type: "api", workspaceId: ws, projectId: project };
    expect(parseRequest({ id: 6, type: "load", source })?.type).toBe("load");
    const old = { ...source, analysisId: ws };
    expect(parseRequest({ id: 6, type: "load", source: old })).toMatchObject({ source: old });
    for (const bad of [
      { ...source, workspaceId: "../x" },
      { ...source, projectId: project.toUpperCase() },
      { ...source, analysisId: "../x" },
    ]) {
      expect(parseRequest({ id: 6, type: "load", source: bad })).toBeUndefined();
    }
  });

  it("compara dos mapas de un proyecto, con todos los ids UUID (ADR-066)", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    const source = { workspaceId: id, projectId: id, from: id, to: id };
    expect(parseRequest({ id: 7, type: "compare", source: { ...source, extra: 1 } })).toEqual({
      id: 7,
      type: "compare",
      source,
    });
    for (const key of Object.keys(source)) {
      const bad = { ...source, [key]: "../x" };
      expect(parseRequest({ id: 7, type: "compare", source: bad })).toBeUndefined();
    }
  });

  it("rechaza mensajes con otra forma", () => {
    const rejected: unknown[] = [
      null,
      "texto",
      { type: "view", viewId: "root" },
      { id: "1", type: "view", viewId: "root" },
      { id: 1.5, type: "view", viewId: "root" },
      { id: 1, type: "view", viewId: 7 },
      { id: 1, type: "view", viewId: "../etc" },
      { id: 1, type: "view", viewId: "" },
      { id: 1, type: "view", viewId: "a".repeat(201) },
      { id: 1, type: "node", nodeId: "root" },
      { id: 1, type: "node", nodeId: "<b>" },
      { id: 1, type: "node" },
      { id: 1, type: "node", nodeId: "redis", lens: "datos" },
      { id: 1, type: "node", nodeId: "redis", lens: "__proto__" },
      { id: 1, type: "node", nodeId: "redis", lens: 1 },
      { id: 1, type: "node", nodeId: "redis", lens: null },
      { id: 1, type: "borrar" },
      { id: 1, type: "load" },
      { id: 1, type: "load", source: { type: "file", file: "ruta/a/archivo" } },
      { id: 1, type: "load", source: { type: "url", url: "https://evil.example" } },
    ];
    for (const data of rejected) expect(parseRequest(data)).toBeUndefined();
  });
});
