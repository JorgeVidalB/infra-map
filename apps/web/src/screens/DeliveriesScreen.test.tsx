import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { failure, stubApi, type Routes } from "../test-api.ts";
import { DeliveriesScreen, DeliveryScreen } from "./DeliveriesScreen.tsx";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const MAP = "aaaaaaaa-0000-4000-8000-000000000001";
const NEW_MAP = "aaaaaaaa-0000-4000-8000-000000000002";
const DELIVERY = "bbbbbbbb-0000-4000-8000-000000000001";
const TASK = "cccccccc-0000-4000-8000-000000000001";
const OTHER_TASK = "cccccccc-0000-4000-8000-000000000002";
const DATE = "2027-01-02T12:00:00.000Z";
const BASE = `/workspaces/${WS}/projects/${PROJECT}`;

const report = (urgentCount = 0) => ({
  light: urgentCount === 0 ? "amber" : "red",
  problemCount: 1,
  urgentCount,
  problems: [
    { ruleId: "security/env-file", level: "important", message: "Archivo .env", placeCount: 2 },
    { ruleId: null, level: "improvement", message: "<b>Sin ficha</b>", placeCount: 1 },
  ],
});
const facts = (urgentCount = 0) => ({
  repository: "sol/tienda",
  commitSha: "a".repeat(40),
  analyzedAt: DATE,
  report: report(urgentCount),
  parts: [{ id: "web", name: "Tienda web", kind: "frontend", tech: ["React", "Vite"] }],
  partCount: 3,
  services: [{ id: "external:stripe", name: "Stripe", kind: "external", tech: [] }],
  databases: [],
  tableCount: 0,
  deployment: ["Dockerfile: imagen base NodeJS 24"],
  coverage: { complete: true, languages: ["Elixir"], fileCount: 4 },
  checks: [{ name: "ci", state: "ok" }],
});
const texts = {
  intro: "Tu tienda.\nLista.",
  sites: ["https://sol.example.com/"],
  support: "hola@example.com",
  warranty: "",
  urgentReason: "",
};
const summary = { id: DELIVERY, version: 1, createdAt: DATE, author: "Ana" };
const full = {
  ...summary,
  content: {
    projectName: "Tienda",
    facts: facts(),
    texts,
    tasks: [
      { title: "Carrito", state: "done" },
      { title: "Cupones", state: "pending" },
    ],
  },
};
const same = { added: [], removed: [], renamed: [] };
const changes = {
  version: 1,
  createdAt: DATE,
  parts: { added: ["Avisos"], removed: [], renamed: [{ from: "api", to: "Pedidos" }] },
  services: same,
  databases: same,
  problems: {
    added: [],
    gone: [{ ruleId: "security/env-file", level: "important", message: "Archivo .env" }],
    moved: [{ ruleId: null, level: "improvement", message: "<b>Sin ficha</b>", from: 1, to: 3 }],
  },
  doneBefore: [],
  sameAnalyzer: true,
  complete: true,
};
const task = (id: string, title: string, state = "done") => ({
  id,
  kind: "request",
  title,
  detail: "Nota interna",
  priority: "normal",
  state,
  pieces: [],
  ruleId: null,
  assignee: null,
  pull: null,
  author: null,
  createdAt: DATE,
  updatedAt: DATE,
});

function routes(extra: Routes = {}): Routes {
  return {
    [`GET ${BASE}/deliveries`]: { items: [] },
    [`GET ${BASE}/deliveries/preview`]: { analysisId: MAP, facts: facts(), comparisons: [] },
    [`GET ${BASE}/tasks`]: {
      items: [
        task(TASK, "Carrito"),
        task(OTHER_TASK, "Cupones", "pending"),
        task(DELIVERY, "Descartada", "discarded"),
      ],
    },
    ...extra,
  };
}

const PROPS = { workspaceId: WS, projectId: PROJECT };

function renderList(canDeliver = true) {
  const onSaved = vi.fn<(id: string) => void>();
  render(
    <DeliveriesScreen
      client={createApiClient()}
      {...PROPS}
      projectName="Tienda"
      canDeliver={canDeliver}
      renderLink={(_delivery, content) => content}
      onSaved={onSaved}
    />,
  );
  return onSaved;
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  vi.unstubAllGlobals();
});

const problem = (title: string, level: string, placeCount = 0) => ({
  ruleId: null,
  level,
  message: title,
  title,
  why: "Por algo.",
  placeCount,
});

describe("los hallazgos de la última revisión (ADR-070)", () => {
  const lastReview = {
    version: 2,
    createdAt: DATE,
    openCount: 2,
    findings: [{ title: "Pedidos <b>a la vista</b>", risk: "high", why: "Se ven datos de otros." }],
    checked: [{ topic: "Permisos", how: "Con dos cuentas." }],
  };
  const withReview = { ...facts(1), lastReview };

  it("salen en una sola lista, con las mejoras aparte y totales que coinciden", async () => {
    const listed = {
      light: "red",
      problemCount: 2,
      urgentCount: 1,
      improvementCount: 1,
      problems: [
        problem("Pedidos a la vista", "urgent"),
        problem("Cookie sin cifrar", "important", 2),
        problem("Versión sin fijar", "improvement", 1),
      ],
    };
    const review = { version: 2, createdAt: DATE, discardedCount: 1, checked: [] };
    const preview = {
      analysisId: MAP,
      facts: {
        ...facts(1),
        report: listed,
        databases: [{ id: "db", name: "db", kind: "database", tech: [] }],
        storedIn: ["Postgres"],
        lastReview: review,
      },
      comparisons: [],
    };
    stubApi(routes({ [`GET ${BASE}/deliveries/preview`]: preview }));
    renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    const section = await screen.findByRole("region", { name: "Seguridad y problemas conocidos" });
    expect(within(section).getAllByRole("listitem")).toHaveLength(3);
    expect(within(section).getByText("Problemas (2)")).toBeInTheDocument();
    expect(within(section).getByText("Mejoras recomendadas (1)")).toBeInTheDocument();
    expect(section).toHaveTextContent("1 aviso se descartó en ella como falso.");
    expect(section).not.toHaveTextContent("0 lugares");
    expect(screen.queryByRole("region", { name: /^Última revisión/ })).toBeNull();
    expect(screen.getByText("Los datos se guardan en Postgres.")).toBeInTheDocument();
  });

  it("en una entrega de antes, salen aparte, con lo que se revisó a mano, y piden el motivo", async () => {
    const preview = { analysisId: MAP, facts: withReview, comparisons: [] };
    stubApi(routes({ [`GET ${BASE}/deliveries/preview`]: preview }));
    renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    const section = within(
      await screen.findByRole("region", { name: /^Última revisión: versión 2/ }),
    );
    expect(section.getByText("Pedidos <b>a la vista</b>")).toBeInTheDocument();
    expect(section.getByText(/^Quedan 2 hallazgos sin resolver/)).toHaveTextContent(
      "1 ya está en la lista anterior.",
    );
    const manual = screen.getByRole("region", { name: "Qué se revisó a mano" });
    expect(manual).toHaveTextContent("Permisos: Con dos cuentas.");
    expect(screen.getByText(/quítalo en «Revisiones»/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar entrega" })).toBeDisabled();
  });
});

describe("preparar una entrega", () => {
  it("enseña cómo queda mientras se escribe, y guarda lo revisado", async () => {
    const calls = stubApi(routes({ [`POST ${BASE}/deliveries`]: summary }));
    const onSaved = renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    await screen.findByLabelText("Qué se entrega");
    type("Nombre del proyecto en el informe", " La tienda de Sol ");
    type("Qué se entrega", "Una tienda");
    type("Direcciones, una por línea", " https://sol.example.com \n\nhttps://sol.example.com");
    const preview = screen.getByRole("article", { name: "Informe de entrega" });
    expect(within(preview).getByText("Una tienda")).toBeInTheDocument();
    expect(within(preview).getByText("Borrador")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Descartada/)).toBeNull();
    expect(document.body.textContent).not.toContain("Nota interna");
    fireEvent.click(screen.getByLabelText(/Cupones/));
    expect(within(preview).queryByText("Cupones")).toBeNull();
    click("Guardar entrega");
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(DELIVERY));
    expect(calls.find((call) => call.route === `POST ${BASE}/deliveries`)?.body).toEqual({
      analysisId: MAP,
      projectName: "La tienda de Sol",
      texts: {
        intro: "Una tienda",
        sites: ["https://sol.example.com"],
        support: "",
        warranty: "",
        urgentReason: "",
      },
      taskIds: [TASK],
    });
  });

  it("parte de los textos de la última, menos el motivo", async () => {
    const last = {
      ...full,
      content: { ...full.content, texts: { ...texts, urgentReason: "Antes" } },
    };
    stubApi(
      routes({
        [`GET ${BASE}/deliveries`]: { items: [summary] },
        [`GET ${BASE}/deliveries/${DELIVERY}`]: last,
        [`GET ${BASE}/deliveries/preview`]: { analysisId: MAP, facts: facts(1), comparisons: [] },
      }),
    );
    renderList();
    await screen.findByText("Versión 1");
    click("Preparar entrega");
    expect(await screen.findByRole("textbox", { name: "Soporte" })).toHaveValue("hola@example.com");
    expect(screen.getByLabelText(/Por qué se entrega con problemas urgentes/)).toHaveValue("");
    expect(screen.getByRole("button", { name: "Guardar entrega" })).toBeDisabled();
    type(/Por qué se entrega con problemas urgentes/, "Se arregla el lunes");
    expect(screen.getByRole("button", { name: "Guardar entrega" })).toBeEnabled();
  });

  it("dice qué cambió desde la última, y deja elegir no comparar", async () => {
    const calls = stubApi(
      routes({
        [`GET ${BASE}/deliveries`]: { items: [summary] },
        [`GET ${BASE}/deliveries/${DELIVERY}`]: full,
        [`GET ${BASE}/deliveries/preview`]: {
          analysisId: MAP,
          facts: facts(),
          comparisons: [{ id: DELIVERY, changes }],
        },
        [`POST ${BASE}/deliveries`]: summary,
      }),
    );
    const onSaved = renderList();
    await screen.findByText("Versión 1");
    click("Preparar entrega");
    const section = await screen.findByRole("region", { name: /^Qué cambió desde la versión 1/ });
    expect(section).toHaveTextContent("Trabajo terminadoCarrito");
    expect(section).toHaveTextContent("Partes nuevasAvisos");
    expect(section).toHaveTextContent("Pedidos (antes, api)");
    expect(section).toHaveTextContent(/ya no aparecenRevisa si un archivo de claves/);
    expect(section).toHaveTextContent("<b>Sin ficha</b>: de 1 a 3 lugares");
    expect(section).not.toHaveTextContent("mejoras de la herramienta");
    type("Decir qué cambió desde", "");
    expect(screen.queryByRole("region", { name: /^Qué cambió/ })).toBeNull();
    type("Decir qué cambió desde", DELIVERY);
    click("Guardar entrega");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const sent = calls.find((call) => call.route === `POST ${BASE}/deliveries`);
    expect(sent?.body).toMatchObject({ sinceId: DELIVERY });
  });

  it("una tarea que no salió en la última no vuelve marcada, y lo dice", async () => {
    const content = { ...full.content, tasks: [{ title: "Carrito", state: "done" }] };
    stubApi(
      routes({
        [`GET ${BASE}/deliveries`]: { items: [summary] },
        [`GET ${BASE}/deliveries/${DELIVERY}`]: { ...full, content },
      }),
    );
    renderList();
    await screen.findByText("Versión 1");
    click("Preparar entrega");
    expect(await screen.findByLabelText(/Carrito/)).toBeChecked();
    expect(screen.getByLabelText(/Cupones · pendiente · no salió/)).not.toBeChecked();
  });

  it("una dirección que no es web no se guarda ni se enlaza", async () => {
    stubApi(routes());
    renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    await screen.findByLabelText("Qué se entrega");
    type("Direcciones, una por línea", "javascript:alert(1)");
    expect(screen.getByRole("alert")).toHaveTextContent("no es una dirección completa");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: "Guardar entrega" })).toBeDisabled();
  });

  it("con un mapa más nuevo deja cargarlo sin perder lo escrito", async () => {
    const api = routes({ [`POST ${BASE}/deliveries`]: failure(409, "map_outdated") });
    const calls = stubApi(api);
    renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    await screen.findByLabelText("Garantía");
    type("Garantía", "Tres meses");
    click("Guardar entrega");
    await screen.findByText(/Hay un mapa más nuevo/);
    api[`GET ${BASE}/deliveries/preview`] = {
      analysisId: NEW_MAP,
      facts: facts(),
      comparisons: [],
    };
    api[`POST ${BASE}/deliveries`] = summary;
    click("Cargar el mapa nuevo");
    await waitFor(() =>
      expect(calls.filter((call) => call.route.endsWith("/preview"))).toHaveLength(2),
    );
    await waitFor(() => expect(screen.queryByText(/Hay un mapa más nuevo/)).toBeNull());
    expect(screen.getByRole("textbox", { name: "Garantía" })).toHaveValue("Tres meses");
    click("Guardar entrega");
    await waitFor(() => expect(calls.at(-1)?.body).toMatchObject({ analysisId: NEW_MAP }));
  });

  it("sin mapa lo explica", async () => {
    stubApi(routes({ [`GET ${BASE}/deliveries/preview`]: failure(404, "not_found") }));
    renderList();
    await screen.findByText("Todavía no hay ninguna.");
    click("Preparar entrega");
    expect(await screen.findByText(/todavía no tiene mapa/)).toBeInTheDocument();
  });

  it("quien no es dueño las ve, sin prepararlas ni borrarlas", async () => {
    stubApi(routes({ [`GET ${BASE}/deliveries`]: { items: [summary] } }));
    renderList(false);
    await screen.findByText("Versión 1");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("una entrega guardada", () => {
  it("se lee entera, con los problemas explicados y el texto del mapa como texto", async () => {
    stubApi(routes({ [`GET ${BASE}/deliveries/${DELIVERY}`]: full }));
    const print = vi.fn<() => void>();
    vi.stubGlobal("print", print);
    render(<DeliveryScreen client={createApiClient()} {...PROPS} deliveryId={DELIVERY} />);
    const article = await screen.findByRole("article", { name: "Informe de entrega" });
    const has = (title: string) => within(article).getByRole("region", { name: title }).textContent;
    expect(article).toHaveTextContent("Versión 1");
    expect(has("Qué partes tiene")).toBe(
      "Qué partes tieneTienda webLa parte que se ve y se usa en la pantalla.Y 2 más.",
    );
    expect(has("Anexo técnico")).toContain("Tienda web: React, Vite");
    expect(has("Anexo técnico")).toContain(`Referencia del código: ${"a".repeat(12)}`);
    expect(has("Seguridad y problemas conocidos")).toContain("Hay 1 problema sin resolver");
    expect(has("Seguridad y problemas conocidos")).toContain("Revisa si un archivo de claves");
    expect(has("Seguridad y problemas conocidos")).toContain("<b>Sin ficha</b>");
    expect(has("Trabajo hecho")).toContain("Carrito");
    expect(has("Trabajo pendiente")).toContain("Cupones");
    expect(has("Código sin analizar")).toContain("1 lenguaje de programación");
    expect(has("Anexo técnico")).toContain("Elixir");
    expect(within(article).queryByRole("region", { name: "Garantía" })).toBeNull();
    expect(document.title).toBe("Entrega 1 - Tienda");
    click("Imprimir o guardar en PDF");
    expect(print).toHaveBeenCalledOnce();
  });

  it("enseña los textos con los que se guardó, no los de ahora (ADR-067)", async () => {
    const review = {
      summary: "Frase de entonces.",
      looksFor: ["Buscaba esto"],
      looksForNote: "Nota.",
      notReviewed: ["No miraba esto"],
      notReviewedNote: "Otra nota.",
      unanalyzed: ["Faltaba esto"],
    };
    const [first] = report().problems;
    const problems = [{ ...first, title: "Título de entonces", why: "Motivo de entonces" }];
    const saved = { ...facts(), review, report: { ...report(), problems } };
    const gone = [{ ...changes.problems.gone[0], title: "Se fue con este título" }];
    const content = {
      ...full.content,
      facts: saved,
      changes: {
        ...changes,
        problems: {
          ...changes.problems,
          gone,
          discarded: [{ ruleId: null, level: "important", message: "x", title: "Era falso" }],
        },
      },
    };
    stubApi(routes({ [`GET ${BASE}/deliveries/${DELIVERY}`]: { ...full, content } }));
    render(<DeliveryScreen client={createApiClient()} {...PROPS} deliveryId={DELIVERY} />);
    const article = await screen.findByRole("article", { name: "Informe de entrega" });
    for (const text of [
      review.summary,
      ...review.looksFor,
      ...review.notReviewed,
      ...review.unanalyzed,
      "Título de entonces",
      "Motivo de entonces",
      "Se fue con este título",
      "Avisos descartados al revisarEra falso",
    ]) {
      expect(article).toHaveTextContent(text);
    }
    expect(article).not.toHaveTextContent("Inyección SQL");
    expect(article).not.toHaveTextContent("Revisa si un archivo de claves");
  });

  it("sin cambios lo dice, y avisa de lo que no se pudo comparar", async () => {
    const quiet = {
      ...changes,
      parts: same,
      problems: { added: [], gone: [], moved: [] },
      doneBefore: ["Carrito"],
      sameAnalyzer: null,
      complete: false,
    };
    const saved = { ...full, version: 2, content: { ...full.content, changes: quiet } };
    stubApi(routes({ [`GET ${BASE}/deliveries/${DELIVERY}`]: saved }));
    render(<DeliveryScreen client={createApiClient()} {...PROPS} deliveryId={DELIVERY} />);
    const section = await screen.findByRole("region", { name: /^Qué cambió desde la versión 1/ });
    expect(section).toHaveTextContent("No vemos cambios desde esa versión");
    expect(section).toHaveTextContent("puede faltar algún cambio");
    expect(section).not.toHaveTextContent("mejoras de la herramienta");
  });

  it("una respuesta con otra forma no se pinta", async () => {
    const broken = { ...full, content: { ...full.content, facts: { ...facts(), parts: [{}] } } };
    stubApi(routes({ [`GET ${BASE}/deliveries/${DELIVERY}`]: broken }));
    render(<DeliveryScreen client={createApiClient()} {...PROPS} deliveryId={DELIVERY} />);
    expect(await screen.findByText(/algo inesperado/)).toBeInTheDocument();
  });
});
