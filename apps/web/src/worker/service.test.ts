import example from "@infra-map/graph-schema/examples/nova-store.graph.json?raw";
import { describe, expect, it } from "vitest";
import { ROOT_VIEW } from "../graph/views.ts";
import type { GraphService } from "./protocol.ts";
import { createLocalService, handleRequest } from "./service.ts";

const asFile = (text: string) => new File([text], "graph.json", { type: "application/json" });

describe("createLocalService", () => {
  it("carga un archivo válido y devuelve la cabecera sin los nodos", async () => {
    const service = createLocalService();
    const result = await service.load({ type: "file", file: asFile(example) });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.info.project.name).toBe("Nova Store");
    expect(result.info.summary.nodeCount).toBe(37);
    expect(Object.keys(result.info)).not.toContain("nodes");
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
