import { describe, expect, it } from "vitest";
import { ROOT_VIEW } from "../graph/views.ts";
import {
  historyState,
  readHistoryState,
  readUrl,
  readCompare,
  readVersion,
  readViewParams,
  routeSearchFor,
  searchFor,
} from "./url.ts";

const ON_MAP = { node: undefined, lens: undefined, screen: "map" } as const;

describe("readUrl (tarea 4.3, N4: la URL es entrada no confiable)", () => {
  it("abre un ejemplo de la lista con su vista", () => {
    expect(readUrl("?ejemplo=nova-store&vista=auth")).toEqual({
      example: "nova-store",
      view: "auth",
      screen: "map",
    });
    expect(readUrl("?ejemplo=infra-map")).toEqual({
      example: "infra-map",
      view: ROOT_VIEW,
      screen: "report",
    });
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
      expect(readUrl(search)).toEqual({ example: undefined, view: ROOT_VIEW, screen: "report" });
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

  it("la pestaña: el informe, salvo que el enlace lleve a algo del mapa (6B.1, F7)", () => {
    const cases: [string, string][] = [
      ["", "report"],
      ["&pantalla=mapa", "map"],
      ["&pantalla=informe", "report"],
      ["&pantalla=tareas", "report"],
      ["&pantalla=cambios", "report"],
      ["&pantalla=%3Cb%3E", "report"],
      ["&vista=nova", "map"],
      ["&nodo=redis", "map"],
      ["&lente=datos", "map"],
      ["&vista=nova&pantalla=informe", "report"],
      ["&vista=../x", "report"],
    ];
    for (const [search, expected] of cases) {
      expect(readUrl(`?ejemplo=nova-store${search}`).screen).toBe(expected);
    }
  });

  it("si un parámetro se repite, cuenta el primero", () => {
    expect(readUrl("?ejemplo=nova-store&ejemplo=infra-map").example).toBe("nova-store");
  });
});

describe("searchFor", () => {
  it("omite la vista raíz y codifica los ids", () => {
    expect(searchFor("nova-store", { ...ON_MAP, view: ROOT_VIEW })).toBe(
      "?ejemplo=nova-store&pantalla=mapa",
    );
    expect(searchFor("infra-map", { ...ON_MAP, view: "app:apps/web" })).toBe(
      "?ejemplo=infra-map&vista=app%3Aapps%2Fweb",
    );
    expect(readUrl(searchFor("infra-map", { ...ON_MAP, view: "app:apps/web" })).view).toBe(
      "app:apps/web",
    );
  });

  it("añade el nodo seleccionado", () => {
    expect(searchFor("nova-store", { ...ON_MAP, view: "nova", node: "redis" })).toBe(
      "?ejemplo=nova-store&vista=nova&nodo=redis",
    );
  });

  it("añade la lente con su nombre en español (tarea 5.4)", () => {
    expect(searchFor("nova-store", { ...ON_MAP, view: ROOT_VIEW, lens: "communication" })).toBe(
      "?ejemplo=nova-store&lente=comunicacion",
    );
    expect(
      readUrl(
        searchFor("nova-store", { view: "nova", node: "redis", lens: "data", screen: "map" }),
      ),
    ).toEqual({
      example: "nova-store",
      view: "nova",
      node: "redis",
      lens: "data",
      screen: "map",
    });
  });

  it("con el informe abierto no lleva la vista, el nodo ni la lente (6B.1, F7)", () => {
    const target = { view: "nova", node: "redis", lens: "data", screen: "report" } as const;
    expect(searchFor("nova-store", target)).toBe("?ejemplo=nova-store");
    expect(routeSearchFor(target)).toBe("?pantalla=informe");
  });

  it("un archivo no va en la URL", () => {
    expect(searchFor(undefined, { ...ON_MAP, view: "web" })).toBe("");
    expect(searchFor(undefined, { ...ON_MAP, view: "web", lens: "security" })).toBe("");
  });
});

describe("history.state", () => {
  it("guarda y lee el grafo y la vista", () => {
    const state = historyState({ graph: "p:1", view: "web", screen: "report" });
    expect(readHistoryState(state)).toEqual({ graph: "p:1", view: "web", screen: "report" });
    const withNode = historyState({ graph: "p:1", view: "nova", node: "redis", screen: "map" });
    expect(readHistoryState(withNode)).toEqual({
      graph: "p:1",
      view: "nova",
      node: "redis",
      screen: "map",
    });
    // Un nodo con otra forma se descarta y sin pestaña es el mapa; la entrada sigue valiendo.
    expect(readHistoryState({ infraMap: { graph: "p:1", view: "nova", node: "root" } })).toEqual({
      graph: "p:1",
      view: "nova",
      screen: "map",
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
      screen: "map",
    });
    expect(readViewParams("?vista=../etc&nodo=%3Cb%3E&lente=x&ejemplo=nova-store")).toStrictEqual({
      view: ROOT_VIEW,
      node: undefined,
      lens: undefined,
      screen: "summary",
    });
  });

  it("un proyecto abre su resumen, que no se escribe en la URL (ADR-069)", () => {
    const summary = { ...ON_MAP, view: ROOT_VIEW, screen: "summary" } as const;
    expect(routeSearchFor(summary)).toBe("");
    expect(readViewParams("").screen).toBe("summary");
    expect(readViewParams("?pantalla=informe").screen).toBe("report");
  });

  it("escribe la query sin ejemplo", () => {
    expect(routeSearchFor({ ...ON_MAP, view: ROOT_VIEW })).toBe("?pantalla=mapa");
    expect(routeSearchFor({ ...ON_MAP, view: ROOT_VIEW, screen: "tasks" })).toBe(
      "?pantalla=tareas",
    );
    expect(readViewParams("?pantalla=tareas").screen).toBe("tasks");
    expect(readViewParams("?pantalla=cambios").screen).toBe("changes");
    expect(routeSearchFor({ view: "nova", node: "web", lens: "data", screen: "map" })).toBe(
      "?vista=nova&nodo=web&lente=datos",
    );
  });

  it("los dos mapas que se comparan van solo en su pestaña (ADR-066)", () => {
    const from = "cccccccc-0000-4000-8000-000000000003";
    const to = "dddddddd-0000-4000-8000-000000000004";
    const target = { ...ON_MAP, view: ROOT_VIEW, compare: { from, to } };
    const search = routeSearchFor({ ...target, screen: "changes" });
    expect(search).toBe(`?pantalla=cambios&desde=${from}&hasta=${to}`);
    expect(readCompare(search)).toEqual({ from, to });
    expect(routeSearchFor(target)).toBe("?pantalla=mapa");
    for (const bad of [
      "",
      `?desde=${from}`,
      `?desde=${from}&hasta=${from}`,
      `?desde=x&hasta=${to}`,
    ]) {
      expect(readCompare(bad)).toBeUndefined();
    }
  });

  it("un mapa anterior va en `version`, y solo vale un UUID (ADR-066)", () => {
    const id = "cccccccc-0000-4000-8000-000000000003";
    const search = routeSearchFor({ ...ON_MAP, view: ROOT_VIEW, screen: "changes" }, id);
    expect(search).toBe(`?version=${id}&pantalla=cambios`);
    expect(readVersion(search)).toBe(id);
    for (const bad of ["", "?version=", "?version=../x", `?version=${id.toUpperCase()}`]) {
      expect(readVersion(bad)).toBeUndefined();
    }
  });
});
