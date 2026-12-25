import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createApiClient } from "./api/client.ts";
import { createAppRouter } from "./router.tsx";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("No se encontró #root");

const router = createAppRouter({ api: createApiClient() });

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
