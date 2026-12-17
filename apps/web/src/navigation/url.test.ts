import { describe, expect, it } from "vitest";
import { ROOT_VIEW } from "../graph/views.ts";
import {
  historyState,
  readHistoryState,
  readUrl,
  readViewParams,
  routeSearchFor,
  searchFor,
} from "./url.ts";

describe("readUrl (tarea 4.3, N4: la URL es entrada no confiable)", () => {
  it("abre un ejemplo de la lista con su vista", () => {
    expect(readUrl("?ejemplo=nova-store&vista=auth")).toEqual({
      example: "nova-store",
      view: "auth",
    });
    expect(readUrl("?ejemplo=infra-map")).toEqual({ example: "infra-map", view: ROOT_VIEW });
  });

  it("sin ejemplo de la lista no abre nada, ni la vista", () => {
    for (const search of [
      "",
      "?vista=auth",
      "?ejemplo=",
      "?ejemplo=../../etc/passwd",
      "?ejemplo=https%3A%2F%2Fevil.example%2Fg.json",
      "?ejemplo=__proto__",
      "?ejemplo=constructor",
      "?ejemplo=Nova-Store",
      "?ejemplo=nova-store%00",
    ]) {
      expect(readUrl(search)).toEqual({ example: undefined, view: ROOT_VIEW });
    }
  });

  it("una vista sin forma de id del contrato pasa a root", () => {
    for (const view of [
      "",
      "<script>alert(1)</script>",
      "javascript:alert(1)",
      "../x",
      "-x",
      "a b",
      "a".repeat(201),
    ]) {
      const search = `?${new URLSearchParams({ ejemplo: "nova-store", vista: view }).toString()}`;
      expect(readUrl(search).view).toBe(ROOT_VIEW);
    }
    // Como mucho 200 caracteres, como un id del contrato.
    expect(readUrl(`?ejemplo=nova-store&vista=${"a".repeat(200)}`).view).toBe("a".repeat(200));
  });

  it("lee el nodo seleccionado si tiene forma de id de nodo (tarea 4.4, D5)", () => {
    expect(readUrl("?ejemplo=nova-store&vista=nova&nodo=redis").node).toBe("redis");
    for (const node of ["root", "", "%3Cb%3E", "../x", "a".repeat(201)]) {
      expect(readUrl(`?ejemplo=nova-store&nodo=${node}`).node).toBeUndefined();
    }
    // Sin ejemplo no hay grafo.
    expect(readUrl("?nodo=redis").node).toBeUndefined();
  });

  it("lee la lente solo con un nombre de la lista y con un ejemplo (tarea 5.4, W3)", () => {
    expect(readUrl("?ejemplo=nova-store&lente=seguridad").lens).toBe("security");
    expect(readUrl("?ejemplo=nova-store&vista=nova&lente=comunicacion").lens).toBe("communication");
    for (const lens of ["", "security", "Seguridad", "comunicación", "__proto__", "%3Cb%3E"]) {
      expect(readUrl(`?ejemplo=nova-store&lente=${lens}`).lens).toBeUndefined();
    }
    // Sin ejemplo no hay grafo.
    expect(readUrl("?lente=seguridad").lens).toBeUndefined();
  });

  it("si un parámetro se repite, cuenta el primero", () => {
    expect(readUrl("?ejemplo=nova-store&ejemplo=infra-map").example).toBe("nova-store");
  });
});

describe("searchFor", () => {
  it("omite la vista raíz y codifica los ids", () => {
    expect(searchFor("nova-store", ROOT_VIEW)).toBe("?ejemplo=nova-store");
    expect(searchFor("infra-map", "app:apps/web")).toBe(
      "?ejemplo=infra-map&vista=app%3Aapps%2Fweb",
    );
    expect(readUrl(searchFor("infra-map", "app:apps/web")).view).toBe("app:apps/web");
  });

  it("añade el nodo seleccionado", () => {
    expect(searchFor("nova-store", "nova", "redis")).toBe(
      "?ejemplo=nova-store&vista=nova&nodo=redis",
    );
  });

  it("añade la lente con su nombre en español (tarea 5.4)", () => {
    expect(searchFor("nova-store", ROOT_VIEW, undefined, "communication")).toBe(
      "?ejemplo=nova-store&lente=comunicacion",
    );
    expect(readUrl(searchFor("nova-store", "nova", "redis", "data"))).toEqual({
      example: "nova-store",
      view: "nova",
      node: "redis",
      lens: "data",
    });
  });

  it("un archivo no va en la URL", () => {
    expect(searchFor(undefined, "web")).toBe("");
    expect(searchFor(undefined, "web", undefined, "security")).toBe("");
  });
});

describe("history.state", () => {
  it("guarda y lee el grafo y la vista", () => {
    const state = historyState({ graph: "p:1", view: "web" });
    expect(readHistoryState(state)).toEqual({ graph: "p:1", view: "web" });
    const withNode = historyState({ graph: "p:1", view: "nova", node: "redis" });
    expect(readHistoryState(withNode)).toEqual({ graph: "p:1", view: "nova", node: "redis" });
    // Un nodo con otra forma se descarta; la entrada sigue valiendo.
    expect(readHistoryState({ infraMap: { graph: "p:1", view: "nova", node: "root" } })).toEqual({
      graph: "p:1",
      view: "nova",
    });
  });

  it("rechaza estados con otra forma", () => {
    for (const state of [
      null,
      "web",
      {},
      { infraMap: null },
      { infraMap: { graph: 1, view: "web" } },
      { infraMap: { graph: "p:1", view: "<img>" } },
      { infraMap: { graph: "p:1" } },
    ]) {
      expect(readHistoryState(state)).toBeUndefined();
    }
  });
});

describe("rutas de la API (ADR-034, D5)", () => {
  it("lee vista, nodo y lente sin ejemplo, con las mismas reglas", () => {
    expect(readViewParams("?vista=nova&nodo=web&lente=datos")).toStrictEqual({
      view: "nova",
      node: "web",
      lens: "data",
    });
    expect(readViewParams("?vista=../etc&nodo=%3Cb%3E&lente=x&ejemplo=nova-store")).toStrictEqual({
      view: ROOT_VIEW,
      node: undefined,
      lens: undefined,
    });
  });

  it("escribe la query sin ejemplo, y vacía en la raíz", () => {
    expect(routeSearchFor(ROOT_VIEW)).toBe("");
    expect(routeSearchFor("nova", "web", "data")).toBe("?vista=nova&nodo=web&lente=datos");
  });
});
