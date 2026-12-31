import { describe, expect, it } from "vitest";

import { type DeliveryFacts, type DeliveryPart, MAX_PARTS } from "./delivery.ts";
import { changesSince } from "./delivery-changes.ts";

const part = (id: string, name = id, kind: DeliveryPart["kind"] = "backend"): DeliveryPart => ({
  id,
  name,
  kind,
  tech: [],
});
const problem = (ruleId: string | null, placeCount = 1, message = "aviso") => ({
  ruleId,
  level: "important" as const,
  message,
  placeCount,
});
type Problems = DeliveryFacts["report"]["problems"];

function facts(more: Partial<DeliveryFacts> = {}, problems: Problems = []): DeliveryFacts {
  return {
    repository: null,
    commitSha: null,
    analyzedAt: "2026-12-27T00:00:00.000Z",
    analyzerVersion: "0.0.0+a",
    report: { light: "green", problemCount: 0, urgentCount: 0, problems },
    parts: [],
    partCount: 0,
    services: [],
    databases: [],
    tableCount: 0,
    deployment: [],
    coverage: { complete: true, languages: [], fileCount: 0 },
    checks: [],
    ...more,
  };
}

const TEXTS = { intro: "", sites: [], support: "", warranty: "", urgentReason: "" };
const since = (before: DeliveryFacts, after: DeliveryFacts) =>
  changesSince(
    {
      version: 2,
      createdAt: "2026-12-27T00:00:00.000Z",
      content: {
        projectName: "Tienda",
        facts: before,
        texts: TEXTS,
        tasks: [
          { title: "Carrito", state: "done" },
          { title: "Cupones", state: "doing" },
        ],
      },
    },
    after,
  );

const NONE = { added: [], removed: [], renamed: [] };

const db = (name: string, id = name) => part(id, name, "database");
const databasesOf = (before: Partial<DeliveryFacts>, after: Partial<DeliveryFacts>) =>
  since(facts(before), facts(after)).databases;

describe("qué cambió desde otra entrega (ADR-065)", () => {
  it("dice las partes nuevas, las que ya no están y las que cambian de nombre", () => {
    const { parts } = since(
      facts({ parts: [part("web"), part("api"), part("viejo")] }),
      facts({ parts: [part("web"), part("api", "Avisos"), part("nuevo")] }),
    );
    expect(parts).toEqual({
      added: ["nuevo"],
      removed: ["viejo"],
      renamed: [{ from: "api", to: "Avisos" }],
    });
  });

  it("una parte que cambia de carpeta no es nueva", () => {
    const { parts } = since(
      facts({ parts: [part("a/web", "web")] }),
      facts({ parts: [part("b/web", "web")] }),
    );
    expect(parts).toEqual(NONE);
  });

  it("no confunde la base de datos deducida del código con la dibujada en el mapa", () => {
    const guessed = [part("tech:Postgres", "Postgres", "database")];
    const drawn = [part("database:db", "PostgreSQL", "database")];
    expect(since(facts({ databases: guessed }), facts({ databases: drawn })).databases).toEqual(
      NONE,
    );
    expect(since(facts(), facts({ databases: drawn })).databases.added).toEqual(["PostgreSQL"]);
  });

  it("una base de datos que ya se nombraba no es nueva, aunque cambie de sitio o de nombre (ADR-070)", () => {
    // La anterior solo sabía que había tablas.
    expect(databasesOf({ tableCount: 3 }, { databases: [db("Postgres")] })).toEqual(NONE);
    expect(
      databasesOf({ databases: [db("db")] }, { databases: [db("Postgres", "tech:Postgres")] }),
    ).toEqual(NONE);
    expect(
      databasesOf({ databases: [db("Postgres")] }, { databases: [db("principal", "x")] }),
    ).toEqual(NONE);
    // Otra distinta sí lo es.
    expect(
      databasesOf(
        { databases: [db("Postgres")] },
        { databases: [db("PostgreSQL 16"), db("Redis")] },
      ).added,
    ).toEqual(["Redis"]);
    expect(databasesOf({ databases: [db("Redis")] }, {}).removed).toEqual(["Redis"]);
  });

  it("compara los problemas por su regla o, si no tienen, por su mensaje", () => {
    const { problems } = since(
      facts({}, [problem("a/x"), problem("a/y", 1, "antes"), problem(null, 1, "uno")]),
      facts({}, [problem("a/y", 3, "ahora"), problem("a/z"), problem(null, 1, "dos")]),
    );
    expect(problems.added.map(({ ruleId, message }) => ruleId ?? message)).toEqual(["a/z", "dos"]);
    expect(problems.gone.map(({ ruleId, message }) => ruleId ?? message)).toEqual(["a/x", "uno"]);
    expect(problems.moved).toMatchObject([{ ruleId: "a/y", from: 1, to: 3 }]);
  });

  it("recuerda solo las tareas que ya estaban hechas", () => {
    expect(since(facts(), facts()).doneBefore).toEqual(["Carrito"]);
  });

  it("con una lista recortada no inventa cambios, y lo dice", () => {
    const many = Array.from({ length: MAX_PARTS }, (_, i) => part(`p${i}`));
    const changes = since(facts({ parts: many }), facts({ parts: [part("otra")] }));
    expect(changes).toMatchObject({ parts: NONE, complete: false });
    expect(since(facts(), facts()).complete).toBe(true);
    expect(since(facts({ coverage: null }), facts()).complete).toBe(false);
  });

  it("dice si los dos análisis siguieron las mismas reglas, o que no se sabe", () => {
    expect(since(facts(), facts()).sameAnalyzer).toBe(true);
    expect(since(facts(), facts({ analyzerVersion: "0.0.0+b" })).sameAnalyzer).toBe(false);
    const { analyzerVersion: _, ...old } = facts();
    expect(since(old, facts()).sameAnalyzer).toBeNull();
  });
});
