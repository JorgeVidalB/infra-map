import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getApiClient } from "./api/client.ts";
import { API_ORIGIN } from "./api/config.ts";
import { createAppRouter } from "./router.tsx";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("No se encontró #root");

// Sin API en el build, no se crea su worker (ADR-034, D3).
const router = createAppRouter({ api: API_ORIGIN === undefined ? undefined : getApiClient() });

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
