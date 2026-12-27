import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../api/client.ts";
import { HANDOVER_STEPS } from "../api/parse-handover.ts";
import { failure, stubApi } from "../test-api.ts";
import { HandoverPanel } from "./HandoverPanel.tsx";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const DOMAIN = "aaaaaaaa-0000-4000-8000-000000000001";
const BASE = `/workspaces/${WS}/projects/${PROJECT}/handover`;
const PENDING = { state: "pending", note: "", closedAt: null, closedBy: null };
const DONE = {
  state: "done",
  note: "Aceptado",
  closedAt: "2027-01-02T12:00:00.000Z",
  closedBy: "Ana",
};
const stripe = { id: null, name: "Stripe", fromMap: true, ...PENDING };
const domain = { id: DOMAIN, name: "Dominio", fromMap: false, ...PENDING };
const handover = (code: object = PENDING, accounts: object[] = [stripe]) => ({
  steps: HANDOVER_STEPS.map((step) => Object.assign({ step }, step === "code" ? code : PENDING)),
  accounts,
});

const renderPanel = (canMark = true) =>
  render(
    <HandoverPanel
      client={createApiClient()}
      workspaceId={WS}
      projectId={PROJECT}
      canMark={canMark}
    />,
  );
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("el traspaso", () => {
  it("marca un paso con su nota y dice quién y cuándo", async () => {
    const calls = stubApi({
      [`GET ${BASE}`]: handover(),
      [`PUT ${BASE}/steps/code`]: handover(DONE),
    });
    renderPanel();
    expect(await screen.findByText("Pasos: 0 de 6 · Cuentas: 0 de 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Guía de GitHub" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^https:\/\/docs\.github\.com\//),
    );
    type("Nota de Pasar el código", "Aceptado ");
    type("Estado de Pasar el código", "done");
    expect(await screen.findByText("Pasos: 1 de 6 · Cuentas: 0 de 1")).toBeInTheDocument();
    expect(calls.at(-1)?.body).toEqual({ state: "done", note: "Aceptado" });
    expect(screen.getByText(/2027 · Ana/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar nota" })).toBeNull();
  });

  it("añade una cuenta que falta, sin repetir las que están, y la quita", async () => {
    const routes = {
      [`GET ${BASE}`]: handover(),
      [`PUT ${BASE}/accounts`]: handover(PENDING, [stripe, domain]),
      [`DELETE ${BASE}/accounts/${DOMAIN}`]: undefined,
    };
    const calls = stubApi(routes);
    renderPanel();
    await screen.findByText("Stripe");
    type("Otra cuenta", "stripe");
    expect(screen.getByRole("button", { name: "Añadir" })).toBeDisabled();
    type("Otra cuenta", " Dominio ");
    click("Añadir");
    await screen.findByText("Dominio");
    expect(calls.at(-1)?.body).toEqual({ name: "Dominio", state: "pending", note: "" });
    const accounts = within(screen.getByRole("list", { name: "Cuentas" }));
    // Una del mapa no se quita: se marca «No aplica».
    fireEvent.click(accounts.getByRole("button", { name: /Quitar/ }));
    fireEvent.click(accounts.getByRole("button", { name: /Sí|Confirmar|Quitar/ }));
    await waitFor(() => expect(screen.queryByText("Dominio")).toBeNull());
  });

  it("si la nota lleva una clave, lo dice y no pierde lo escrito", async () => {
    stubApi({
      [`GET ${BASE}`]: handover(),
      [`PUT ${BASE}/steps/keys`]: failure(422, "contains_secret"),
    });
    renderPanel();
    await screen.findByText("Stripe");
    type("Nota de Cambiar las claves", "algo");
    click("Guardar nota");
    const alert = await screen.findByText(/Parece una clave/);
    // Junto a la nota que se rechazó, no al final.
    expect(alert.closest("li")).toHaveTextContent("Cambiar las claves");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByLabelText("Nota de Cambiar las claves")).toHaveValue("algo");
  });

  it("quien no es dueño solo lo lee", async () => {
    stubApi({ [`GET ${BASE}`]: handover(DONE) });
    renderPanel(false);
    expect(await screen.findByText("Aceptado")).toBeInTheDocument();
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
