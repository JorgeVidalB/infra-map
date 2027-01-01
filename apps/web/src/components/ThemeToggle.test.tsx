import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import script from "../../public/theme.js?raw";
import { ThemeToggle } from "./ThemeToggle.tsx";

const KEY = "infra-map:theme";
const root = document.documentElement;

function stubSystem(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: dark, addEventListener: () => {}, removeEventListener: () => {} })),
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function reset() {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete root.dataset["theme"];
}

describe("botón de tema", () => {
  beforeEach(reset);
  afterEach(reset);

  it("sin elegir, sigue al sistema y no guarda nada", () => {
    stubSystem(true);
    render(<ThemeToggle />);
    expect(screen.getByRole("button", { name: "Cambiar a modo claro" })).toBeInTheDocument();
    expect(root.dataset["theme"]).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });

  it("guarda lo elegido, y al volver al tema del sistema lo borra", () => {
    stubSystem(true);
    render(<ThemeToggle />);
    click("Cambiar a modo claro");
    expect(root.dataset["theme"]).toBe("light");
    expect(localStorage.getItem(KEY)).toBe("light");
    click("Cambiar a modo oscuro");
    expect(root.dataset["theme"]).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });

  it("parte de lo que aplicó la carga", () => {
    stubSystem(false);
    root.dataset["theme"] = "dark";
    render(<ThemeToggle />);
    expect(screen.getByRole("button", { name: "Cambiar a modo claro" })).toBeInTheDocument();
  });

  it("la carga lee la misma clave que guarda el botón", () => {
    expect(script).toContain(`getItem("${KEY}")`);
  });
});
