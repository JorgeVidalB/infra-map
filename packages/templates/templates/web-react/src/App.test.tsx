import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { App } from "./App";

test("muestra el título", () => {
  expect(renderToStaticMarkup(<App />)).toContain("<h1>nombre-pieza</h1>");
});
