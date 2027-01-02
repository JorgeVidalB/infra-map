import { render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { expect, it } from "vitest";
import { PrintBar } from "./PrintBar.tsx";

/** Lee el título justo al pintarse el botón, antes de que corran los efectos pendientes. */
function Report({ seen }: { seen: string[] }) {
  useLayoutEffect(() => {
    seen.push(document.title);
  }, [seen]);
  return <PrintBar fileName="Entrega 1" />;
}

it("el nombre del PDF ya está puesto en cuanto se ve el botón de imprimir", () => {
  const seen: string[] = [];
  render(<Report seen={seen} />);
  expect(seen).toEqual(["Entrega 1"]);
});
