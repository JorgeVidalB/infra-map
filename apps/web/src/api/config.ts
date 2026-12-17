/**
 * Origen de la API de este build (ADR-034, D3), o `undefined` si no se configuró: entonces la web
 * no ofrece leer de la API. `vite.config.ts` ya hizo fallar el build si el valor no era válido;
 * aquí se vuelve a comprobar por si acaso.
 */
import { isApiOrigin } from "./origin.ts";

const value: unknown = import.meta.env.VITE_API_ORIGIN;

export const API_ORIGIN: string | undefined =
  typeof value === "string" && isApiOrigin(value) ? value : undefined;
