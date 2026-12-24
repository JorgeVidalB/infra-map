/**
 * Un workspace sin proyectos: qué falta, en palabras sencillas, y un mapa de ejemplo. Los pasos
 * técnicos quedan en la guía, y solo se ofrecen a quien puede subir un análisis.
 */
import { Link } from "@tanstack/react-router";
import type { Role } from "../api/parse.ts";
import { SECONDARY } from "../components/ui.tsx";
import { EXAMPLE_PARAM, SCREEN_PARAM } from "../navigation/url.ts";

const GUIDE =
  "https://github.com/JorgeVidalB/infra-map/blob/develop/docs/guias/api.md#subir-un-grafo-desde-la-cli";

export function EmptyWorkspace({ role }: { role: Role }) {
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <p className="font-medium">Aquí aún no hay ningún mapa</p>
      <p className="text-muted">
        El mapa de un proyecto aparece cuando se analiza su código y se sube el resultado.{" "}
        {role === "viewer"
          ? "Lo verás aquí en cuanto alguien de tu equipo lo suba."
          : "De momento se hace con un comando: si no programas, pídeselo a quien lleve el código."}
      </p>
      <Link
        to="/"
        search={{ [EXAMPLE_PARAM]: "nova-store", [SCREEN_PARAM]: "mapa" }}
        className={SECONDARY}
      >
        Ver un mapa de ejemplo
      </Link>
      {role !== "viewer" && (
        <a href={GUIDE} target="_blank" rel="noreferrer" className="text-accent underline">
          Cómo subir un análisis (para quien programa)
        </a>
      )}
    </div>
  );
}
