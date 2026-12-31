import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { failure, stubApi, type Routes } from "../test-api.ts";
import { ReviewScreen, ReviewsScreen } from "./ReviewsScreen.tsx";
import { SAVE_DELAY_MS } from "./review-draft.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const MAP = "aaaaaaaa-0000-4000-8000-000000000001";
const NEW_MAP = "aaaaaaaa-0000-4000-8000-000000000002";
const REVIEW = "bbbbbbbb-0000-4000-8000-000000000001";
const DATE = "2026-12-30T12:00:00.000Z";
const BASE = `/workspaces/${WS}/projects/${PROJECT}/reviews`;
const DRAFT = `${BASE}/draft`;
const ALERT = "a".repeat(64);

const alert = {
  id: ALERT,
  level: "urgent",
  title: "Una clave a la vista",
  why: "Alguien puede entrar.",
  todo: "Cambiarla.",
  places: [{ path: "api/<b>auth</b>.go", line: 18 }],
  placeCount: 3,
};
const facts = {
  repository: "sol/tienda",
  commitSha: "a".repeat(40),
  analyzedAt: DATE,
  omittedCount: 0,
  languages: [],
  looksFor: ["Claves"],
  looksForNote: "Nota.",
  notReviewed: ["Dependencias con fallos conocidos", "Inyección SQL"],
  notReviewedNote: "Esta lista no incluye todo.",
  unanalyzed: [],
};
const map = (alerts: object[] = [alert]) => ({
  ...facts,
  analyzerVersion: "0.5.0",
  alerts,
  pending: "none",
  scriptCount: 0,
});
const finding = {
  id: ALERT,
  manual: false,
  title: "Con mis palabras",
  risk: "high",
  why: "Alguien puede entrar.",
  evidence: "",
  todo: "Cambiarla.",
  effort: "small",
  priority: "now",
  discarded: false,
  discardReason: "",
};
const content = { projectName: "Sol", conclusion: "", findings: [finding], checked: [] };
const summary = { id: REVIEW, version: 1, createdAt: DATE, author: "Ana" };
const saved = { revision: 1, updatedAt: DATE };

const routes = (extra: Routes = {}): Routes => ({
  [`GET ${BASE}`]: { items: [] },
  [`GET ${DRAFT}`]: { analysisId: MAP, map: map(), draft: null },
  [`PUT ${DRAFT}`]: saved,
  [`POST ${BASE}`]: summary,
  ...extra,
});

const PROPS = { workspaceId: WS, projectId: PROJECT };

function renderList(canReview = true) {
  const onClosed = vi.fn<(id: string) => void>();
  render(
    <ReviewsScreen
      client={createApiClient()}
      {...PROPS}
      projectName="Tienda"
      canReview={canReview}
      renderLink={(_review, text) => text}
      onClosed={onClosed}
    />,
  );
  return onClosed;
}

async function prepare() {
  fireEvent.click(await screen.findByRole("button", { name: "Preparar informe" }));
  await screen.findByLabelText("Nombre del proyecto en el informe");
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const closeButton = () => screen.getByRole("button", { name: "Cerrar informe" });
const sheet = () => screen.getByRole("article", { name: "Informe de revisión" });
/** El último: el hallazgo recién añadido. */
const type = (label: string, value: string) =>
  fireEvent.change(screen.getAllByLabelText(label).at(-1)!, { target: { value } });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("preparar un informe de revisión", () => {
  it("parte de los avisos del mapa y no deja cerrarlo sin el esfuerzo", async () => {
    const calls = stubApi(routes());
    const onClosed = renderList();
    await prepare();
    expect(within(sheet()).getByText("api/<b>auth</b>.go:18")).toBeInTheDocument();
    expect(within(sheet()).getByText("Y 2 lugares más.")).toBeInTheDocument();
    expect(screen.getByText("Falta: esfuerzo.")).toBeInTheDocument();
    expect(closeButton()).toBeDisabled();
    type("Esfuerzo", "small");
    expect(closeButton()).toBeEnabled();
    click("Cerrar informe");
    await waitFor(() => expect(onClosed).toHaveBeenCalledWith(REVIEW));
    const sent = calls.filter(({ route }) => !route.startsWith("GET"));
    expect(sent).toMatchObject([
      {
        route: `PUT ${DRAFT}`,
        body: { revision: 0, content: { findings: [{ id: ALERT, effort: "small" }] } },
      },
      { route: `POST ${BASE}`, body: { analysisId: MAP, revision: 1 } },
    ]);
  });

  it("acepta hallazgos manuales, que cambian la conclusión", async () => {
    stubApi(routes({ [`GET ${DRAFT}`]: { analysisId: MAP, map: map([]), draft: null } }));
    renderList();
    await prepare();
    expect(sheet()).toHaveTextContent(
      "Sin hallazgos en lo que se revisó. Con Infra Map se buscó: Claves.",
    );
    click("Añadir un hallazgo");
    type("Hallazgo", "Un cliente ve los pedidos de otro");
    type("Riesgo", "high");
    type("Esfuerzo", "medium");
    type("Qué puede pasar", "Se ven datos.");
    type("Qué hacer", "Comprobar el dueño.");
    expect(screen.getByText("Falta: evidencia.")).toBeInTheDocument();
    type("Evidencia", "Con dos cuentas de prueba.");
    expect(closeButton()).toBeEnabled();
    expect(sheet()).toHaveTextContent("Encontramos 1 hallazgo, de riesgo alto.");
    expect(sheet()).toHaveTextContent("Revisión manual");
    click("Quitar Un cliente ve los pedidos de otro");
    click("Sí, quitar Un cliente ve los pedidos de otro");
    expect(sheet()).toHaveTextContent("Sin hallazgos en lo que se revisó.");
  });

  it("un aviso falso se descarta con su motivo", async () => {
    stubApi(routes());
    renderList();
    await prepare();
    fireEvent.click(screen.getByLabelText("Es un aviso falso: descartarlo"));
    expect(closeButton()).toBeDisabled();
    type("Por qué se descarta (el cliente lo leerá)", "Es un ejemplo.");
    expect(closeButton()).toBeEnabled();
    const discarded = within(sheet()).getByRole("region", { name: "Avisos descartados" });
    expect(discarded).toHaveTextContent("Una clave a la vista: Es un ejemplo.");
  });

  it("lo revisado a mano sale de «Qué no se revisó», y se puede añadir otra cosa", async () => {
    stubApi(routes());
    renderList();
    await prepare();
    fireEvent.click(screen.getByLabelText("Dependencias con fallos conocidos"));
    type("Cómo revisaste: Dependencias con fallos conocidos", "Con OSV-Scanner.");
    type("Otra cosa que revisaste", " Copias de seguridad ");
    click("Añadir");
    type("Cómo revisaste: Copias de seguridad", "Con una restauración.");
    const missing = within(sheet()).getByRole("region", { name: "Qué no se revisó" });
    expect(missing).not.toHaveTextContent("Dependencias");
    expect(missing).toHaveTextContent("Inyección SQL");
    const checked = within(sheet()).getByRole("region", { name: "Qué se revisó a mano" });
    expect(checked).toHaveTextContent("Con OSV-Scanner.");
    expect(checked).toHaveTextContent("Copias de seguridad: Con una restauración.");
  });

  it("sin mapa lo dice, y quien no es dueño no prepara", async () => {
    stubApi(routes({ [`GET ${DRAFT}`]: failure(404, "not_found") }));
    renderList();
    fireEvent.click(await screen.findByRole("button", { name: "Preparar informe" }));
    expect(await screen.findByText(/todavía no tiene mapa/)).toBeInTheDocument();
  });

  it("quien no es dueño solo los lee", async () => {
    stubApi(routes({ [`GET ${BASE}`]: { items: [summary] } }));
    renderList(false);
    expect(await screen.findByText("Versión 1")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("el borrador", () => {
  it("se guarda solo al dejar de escribir, una vez y sobre lo último guardado", async () => {
    const extra = {
      [`GET ${DRAFT}`]: { analysisId: MAP, map: map(), draft: { ...saved, content } },
    };
    const calls = stubApi(routes(extra));
    renderList();
    await prepare();
    vi.useFakeTimers();
    type("Conclusión (opcional)", "Va");
    type("Conclusión (opcional)", "Va bien");
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS));
    const sent = calls.filter(({ route }) => route === `PUT ${DRAFT}`);
    expect(sent).toMatchObject([
      {
        body: {
          revision: 1,
          content: { conclusion: "Va bien", findings: [{ title: "Con mis palabras" }] },
        },
      },
    ]);
    expect(screen.getByText("Borrador guardado.")).toBeInTheDocument();
  });

  it("se guarda también al volver a la lista", async () => {
    const calls = stubApi(routes());
    renderList();
    await prepare();
    type("Conclusión (opcional)", "Deprisa");
    click("Volver a la lista");
    await waitFor(() =>
      expect(calls.at(-1)).toMatchObject({
        route: expect.stringMatching(/reviews/) as string,
      }),
    );
    expect(calls.filter(({ route }) => route === `PUT ${DRAFT}`)).toMatchObject([
      { body: { content: { conclusion: "Deprisa" } } },
    ]);
  });

  it("si cambió en otra ventana, no lo pisa y deja cargar el otro", async () => {
    const api = routes({ [`PUT ${DRAFT}`]: failure(409, "draft_changed") });
    stubApi(api);
    renderList();
    await prepare();
    type("Esfuerzo", "small");
    click("Cerrar informe");
    expect(await screen.findByText(/cambió en otra ventana/)).toBeInTheDocument();
    api[`GET ${DRAFT}`] = { analysisId: MAP, map: map(), draft: { ...saved, content } };
    click("Cargar el otro borrador");
    expect(await screen.findByDisplayValue("Sol")).toBeInTheDocument();
  });

  it("con un mapa nuevo dice qué avisos salen, y conserva lo escrito", async () => {
    const api = routes({ [`POST ${BASE}`]: failure(409, "map_outdated") });
    stubApi(api);
    renderList();
    await prepare();
    type("Esfuerzo", "small");
    type("Conclusión (opcional)", "Va bien");
    click("Cerrar informe");
    await screen.findByRole("button", { name: "Cargar el mapa nuevo" });
    api[`GET ${DRAFT}`] = {
      analysisId: NEW_MAP,
      map: map([]),
      draft: { ...saved, content: { ...content, conclusion: "Va bien" } },
    };
    click("Cargar el mapa nuevo");
    expect(await screen.findByText(/ya no da estos avisos/)).toBeInTheDocument();
    expect(screen.getByLabelText("Conclusión (opcional)")).toHaveValue("Va bien");
    expect(sheet()).toHaveTextContent("Sin hallazgos en lo que se revisó.");
  });
});

describe("un informe cerrado", () => {
  const { discarded: _discarded, discardReason: _reason, ...shown } = finding;
  const report = {
    ...facts,
    projectName: "Sol",
    light: "red",
    summary: "Encontramos 1 hallazgo, de riesgo alto.",
    conclusion: "Arreglar la clave.",
    findings: [{ ...shown, places: alert.places, placeCount: 1 }],
    checked: [],
    discarded: [],
  };

  it("se lee entero, y sus apartados no se parten al imprimir", async () => {
    stubApi({ [`GET ${BASE}/${REVIEW}`]: { ...summary, content: report } });
    render(<ReviewScreen client={createApiClient()} {...PROPS} reviewId={REVIEW} />);
    const page = await screen.findByRole("article", { name: "Informe de revisión" });
    expect(page).toHaveTextContent("Versión 1");
    expect(page).toHaveTextContent("Arreglar la clave.");
    expect(within(page).getByRole("region", { name: "Qué no se revisó" })).toHaveClass(
      "break-inside-avoid",
    );
    expect(document.title).toBe("Revisión 1 - Sol");
  });

  it("una respuesta rara no se pinta", async () => {
    const wrong = { ...report, light: "azul" };
    stubApi({ [`GET ${BASE}/${REVIEW}`]: { ...summary, content: wrong } });
    render(<ReviewScreen client={createApiClient()} {...PROPS} reviewId={REVIEW} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("algo inesperado");
  });
});
