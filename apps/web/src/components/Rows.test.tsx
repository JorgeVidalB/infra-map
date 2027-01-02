import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Rows } from "./Rows.tsx";

const ROW_HEIGHT = 40;

/** jsdom no mide: cada fila ocupa lo mismo, una debajo de otra. */
function stubHeights() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const index = this.tagName === "LI" ? [...this.parentElement!.children].indexOf(this) : -1;
    return new DOMRect(0, 0, 100, (index + 1) * ROW_HEIGHT);
  });
}

function List({ count }: { count: number }) {
  return (
    <Rows>
      <ul aria-label="Filas">
        {Array.from({ length: count }, (_, i) => `Fila ${i + 1}`).map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </Rows>
  );
}

const maxHeight = () => screen.getByRole("list").parentElement!.style.maxHeight;

afterEach(() => vi.restoreAllMocks());

describe("Rows", () => {
  it("con más de cinco filas deja a la vista cinco, sin quitar ninguna", () => {
    stubHeights();
    render(<List count={8} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(maxHeight()).toBe("min(200px, 75vh)");
  });

  it("con cinco o menos no limita nada, tampoco tras un filtro", () => {
    stubHeights();
    const { rerender } = render(<List count={6} />);
    expect(maxHeight()).not.toBe("");
    rerender(<List count={5} />);
    expect(maxHeight()).toBe("");
  });
});
